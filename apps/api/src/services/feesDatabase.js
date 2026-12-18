import {
  customHeadsFor,
  CLASS_KEYS,
  computeDues,
  creditsFromReceipts,
  feesStartAfter,
  moduleDues,
} from "@erp/shared";

const emptyTotals = () => ({
  students: 0,
  billedPaise: 0,
  paidPaise: 0,
  rebatePaise: 0,
  outstandingPaise: 0,
  dueNowPaise: 0,
  overduePaise: 0,
});

/**
 * One row per student with the numbers from the SAME fee engine the cashier uses (so this
 * screen can never disagree with Collect Fee). Fees are worked out for the filtered students
 * only; the fee-status filter, sort and paging then run on those rows.
 */
export async function buildFeeRows({ deps, tenantId, fy, filters, asOf }) {
  const students = await deps.studentStore.forFees(tenantId, filters);
  const ids = students.map((s) => s._id);
  const chart = await deps.feeStore.get(tenantId, fy);
  const [chargeRows, receipts, rebates, advancesBy] = ids.length
    ? await Promise.all([
        deps.chargeStore.listForStudents(tenantId, ids, fy),
        deps.receiptStore.linesForStudents(tenantId, ids, fy),
        deps.rebateStore.activeForStudents(tenantId, ids, fy),
        deps.advanceStore.listForStudents(tenantId, ids, fy),
      ])
    : [[], [], [], new Map()];

  const group = (rows) => {
    const m = new Map();
    for (const r of rows) {
      const k = String(r.studentId);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    }
    return m;
  };
  const chargesBy = group(chargeRows);
  const receiptsBy = group(receipts);
  const rebatesBy = group(rebates);

  return students.map((s) => {
    const key = String(s._id);
    const charges = (chargesBy.get(key) ?? []).map((c) => ({
      id: String(c._id),
      head: c.head,
      period: c.period,
      dueDate: c.dueDate,
      amount: c.amountPaise,
      revision: c.revisionPaise ?? 0,
    }));
    const active = rebatesBy.get(key) ?? [];
    const concessionLines = active.flatMap((r) => r.lines);
    const mine = [
      ...(receiptsBy.get(key) ?? []),
      ...(concessionLines.length ? [{ lines: [], concessionLines }] : []),
    ];
    const config = chart ?? undefined;
    // The school's own monthly heads, by the receipt they go on (they count as school / bus fees).
    const ownSchool = customHeadsFor(config, "school").map((h) => h.key);
    const ownBus = customHeadsFor(config, "transport").map((h) => h.key);
    const own = [...ownSchool, ...ownBus];
    // Advance carried from the closed year counts like a rebate here (not money received).
    const advances = advancesBy.get(key) ?? [];
    const all = computeDues({
      charges,
      credits: creditsFromReceipts(mine),
      asOf,
      config,
      advances,
    });
    // Per fee head (one line per head the student has): what was billed, paid, rebated and is
    // due till the chosen day. The Fees Database columns (and the Excel export) read from here.
    const byHead = {};
    for (const inst of all.instalments)
      for (const it of inst.items) {
        const h = (byHead[it.head] ??= {
          billed: 0,
          paid: 0,
          rebate: 0,
          dueNow: 0,
          tillBilled: 0,
          tillPaid: 0,
          tillRebate: 0,
        });
        h.billed += it.amount;
        h.paid += it.paid;
        h.rebate += it.concession;
        if (inst.isDue) {
          h.dueNow += it.due;
          // everything that has fallen due up to the chosen day (the Dashboard month tables)
          h.tillBilled += it.amount;
          h.tillPaid += it.paid;
          h.tillRebate += it.concession;
        }
      }
    const sumHeads = (heads, field) =>
      heads.reduce((n, k) => n + (byHead[k]?.[field] ?? 0), 0);
    const tillOf = (sum, newHeads, oldHeads) => ({
      oldPaise: sum(oldHeads, "dueNow"),
      receivablePaise: sum(newHeads, "tillBilled"),
      paidPaise: sum(newHeads, "tillPaid"),
      rebatePaise: sum(newHeads, "tillRebate"),
      // old fees paid / rebated are already taken off by `dueNow`, so old is what is STILL owed
      hasAny: sum([...newHeads, ...oldHeads], "billed") > 0,
    });
    // One kind (School / Bus), every head incl. old fees, up to the chosen day. These always satisfy
    // billed - paid - rebate = due, so the Dashboard rows reconcile.
    const kindTill = (heads) => ({
      billedPaise: sumHeads(heads, "tillBilled"),
      paidPaise: sumHeads(heads, "tillPaid"),
      rebatePaise: sumHeads(heads, "tillRebate"),
      dueNowPaise: sumHeads(heads, "dueNow"),
    });
    const schoolDues = moduleDues({
      kind: "school",
      charges,
      receipts: mine,
      asOf,
      config,
      advances,
    });
    const transportDues = moduleDues({
      kind: "transport",
      charges,
      receipts: mine,
      asOf,
      config,
      advances,
    });
    const school = schoolDues.totals;
    const transport = transportDues.totals;
    return {
      id: key,
      admissionNo: s.admissionNo,
      name: s.name,
      fatherName: s.fatherName ?? "",
      address: s.address ?? "",
      contactNo: s.contactNo ?? "",
      classKey: s.classKey,
      section: s.section ?? "",
      village: s.village ?? "",
      usesTransport: !!s.usesTransport,
      isNewAdmission: !!s.isNewAdmission,
      isRTE: !!s.isRTE,
      status: s.status,
      planPosted: charges.length > 0,
      startsLater: feesStartAfter(s, fy), // next-year admission: no fees expected yet
      billedPaise: all.totals.billed,
      paidPaise: all.totals.paid,
      rebatePaise: all.totals.concession,
      advanceAdjustedPaise: all.totals.adjusted, // already inside rebatePaise
      // What year close carries on: the advance still unused at the end of this year.
      unusedAdvance: [
        ...schoolDues.unusedAdvance,
        ...transportDues.unusedAdvance,
      ],
      outstandingPaise: all.totals.outstanding,
      dueNowPaise: all.totals.dueNow,
      overduePaise: all.totals.overdue,
      // The columns of the school's own sheet. Receivable, paid and due ALL count only the instalments
      // that have fallen due by the chosen day (so receivable - paid - rebate = due, never 6 vs 5 months).
      cols: {
        oldSchoolDue: sumHeads(["old_fees"], "dueNow"),
        oldBusDue: sumHeads(["transport_old"], "dueNow"),
        newSchoolReceivable: sumHeads(["tuition"], "tillBilled"),
        newBusReceivable: sumHeads(["transport"], "tillBilled"),
        admReceivable: sumHeads(["admission"], "tillBilled"),
        formReceivable: sumHeads(["form"], "tillBilled"),
        newSchoolPaid: sumHeads(["tuition"], "tillPaid"),
        newBusPaid: sumHeads(["transport"], "tillPaid"),
        admPaid: sumHeads(["admission"], "tillPaid"),
        formPaid: sumHeads(["form"], "tillPaid"),
        schoolRebate: sumHeads(["old_fees", "tuition", "form"], "rebate"),
        transportRebate: sumHeads(["transport_old", "transport"], "rebate"),
        admissionRebate: sumHeads(["admission"], "rebate"),
        newSchoolDue: sumHeads(["tuition"], "dueNow"),
        newBusDue: sumHeads(["transport"], "dueNow"),
        admDue: sumHeads(["admission"], "dueNow"),
        formDue: sumHeads(["form"], "dueNow"),
        // The school's own heads (all of them together; the Excel export lists them by name).
        ownReceivable: sumHeads(own, "tillBilled"),
        ownPaid: sumHeads(own, "tillPaid"),
        ownDue: sumHeads(own, "dueNow"),
        ownByHead: Object.fromEntries(
          own.map((k) => [
            k,
            {
              receivable: sumHeads([k], "tillBilled"),
              paid: sumHeads([k], "tillPaid"),
              due: sumHeads([k], "dueNow"),
            },
          ]),
        ),
      },
      // Up to the chosen day: old unpaid fees, then billed / paid / rebate of the instalments that
      // fell due. School = every head except transport; Bus = the two transport heads.
      till: {
        school: tillOf(
          sumHeads,
          ["tuition", "admission", "form", ...ownSchool],
          ["old_fees"],
        ),
        bus: tillOf(sumHeads, ["transport", ...ownBus], ["transport_old"]),
      },
      school: {
        outstandingPaise: school.outstanding,
        dueNowPaise: school.dueNow,
        overduePaise: school.overdue,
        ...kindTill(["old_fees", "tuition", "admission", "form", ...ownSchool]),
      },
      transport: {
        outstandingPaise: transport.outstanding,
        dueNowPaise: transport.dueNow,
        overduePaise: transport.overdue,
        ...kindTill(["transport_old", "transport", ...ownBus]),
      },
    };
  });
}

const FEE_STATUS = {
  noplan: (r) => !r.planPosted && !r.startsLater,
  overdue: (r) => r.overduePaise > 0,
  pending: (r) => r.dueNowPaise > 0,
  clear: (r) => r.planPosted && r.dueNowPaise === 0,
  // The school's "school fee paid, bus fee still pending" list.
  school_paid_bus_pending: (r) =>
    r.usesTransport &&
    r.planPosted &&
    r.school.dueNowPaise === 0 &&
    r.transport.dueNowPaise > 0,
};

export function filterRows(rows, { feeStatus, minDuePaise, maxDuePaise }) {
  let out = rows;
  if (feeStatus && FEE_STATUS[feeStatus])
    out = out.filter(FEE_STATUS[feeStatus]);
  if (minDuePaise !== undefined)
    out = out.filter((r) => r.dueNowPaise >= minDuePaise);
  if (maxDuePaise !== undefined)
    out = out.filter((r) => r.dueNowPaise <= maxDuePaise);
  return out;
}

const SORTERS = {
  admissionNo: (a, b) =>
    a.admissionNo.localeCompare(b.admissionNo, "en", { numeric: true }),
  name: (a, b) => a.name.localeCompare(b.name),
  class: (a, b) =>
    CLASS_KEYS.indexOf(a.classKey) - CLASS_KEYS.indexOf(b.classKey) ||
    a.section.localeCompare(b.section) ||
    a.admissionNo.localeCompare(b.admissionNo, "en", { numeric: true }),
  outstanding: (a, b) => a.outstandingPaise - b.outstandingPaise,
  dueNow: (a, b) => a.dueNowPaise - b.dueNowPaise,
  paid: (a, b) => a.paidPaise - b.paidPaise,
};

export function sortRows(rows, sort = "admissionNo", dir = "asc") {
  const cmp = SORTERS[sort] ?? SORTERS.admissionNo;
  const way = dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => way * cmp(a, b) || SORTERS.admissionNo(a, b));
}

export function totalsOf(rows) {
  const t = emptyTotals();
  for (const r of rows) {
    t.students += 1;
    t.billedPaise += r.billedPaise;
    t.paidPaise += r.paidPaise;
    t.rebatePaise += r.rebatePaise;
    t.outstandingPaise += r.outstandingPaise;
    t.dueNowPaise += r.dueNowPaise;
    t.overduePaise += r.overduePaise;
  }
  return t;
}

/**
 * School and Bus separately, up to the chosen day: billed, collected, rebate, due, and what is
 * posted but not yet due. billed - collected - rebate = due, row by row.
 */
export function totalsByKind(rows) {
  const make = () => ({
    billedPaise: 0,
    paidPaise: 0,
    rebatePaise: 0,
    dueNowPaise: 0,
    overduePaise: 0,
    notYetDuePaise: 0,
  });
  const out = { school: make(), bus: make() };
  for (const r of rows) {
    for (const [key, k] of [
      ["school", r.school],
      ["bus", r.transport],
    ]) {
      const t = out[key];
      t.billedPaise += k.billedPaise;
      t.paidPaise += k.paidPaise;
      t.rebatePaise += k.rebatePaise;
      t.dueNowPaise += k.dueNowPaise;
      t.overduePaise += k.overduePaise;
      t.notYetDuePaise += Math.max(0, k.outstandingPaise - k.dueNowPaise);
    }
  }
  return out;
}
