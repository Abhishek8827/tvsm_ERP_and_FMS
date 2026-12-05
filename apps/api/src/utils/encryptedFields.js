import {
  decryptFields,
  decryptValue,
  encryptFields,
  encryptUpdate,
  encryptValue,
} from "./fieldCrypto.js";

/**
 * Mongoose plugin: the listed fields are encrypted before they reach MongoDB and opened again
 * when read (also for .lean()). Covers save, insertMany, update queries and reads. Bulk writes
 * and pipeline updates do NOT go through it, so never put these fields in one.
 */
export function encryptedFields(schema, { fields }) {
  schema.pre("save", function () {
    for (const f of fields)
      if (this.isModified(f)) this.set(f, encryptValue(this.get(f)));
  });
  // Mongoose 9 passes the array of documents straight to the hook (no next callback).
  schema.pre("insertMany", function (docs) {
    const list = Array.isArray(docs) ? docs : [docs];
    for (let i = 0; i < list.length; i += 1) {
      if (!list[i]) continue;
      if (list[i].toObject) {
        for (const f of fields) list[i].set(f, encryptValue(list[i].get(f)));
      } else list[i] = encryptFields(list[i], fields);
    }
  });
  schema.pre(["findOneAndUpdate", "updateOne", "updateMany"], function () {
    const update = this.getUpdate();
    if (update && !Array.isArray(update))
      this.setUpdate(encryptUpdate(update, fields));
  });
  const open = (res) => {
    const list = Array.isArray(res) ? res : [res];
    for (const doc of list) {
      if (!doc) continue;
      if (doc.toObject) {
        for (const f of fields)
          if (doc.get(f) !== undefined) doc.set(f, decryptValue(doc.get(f)));
      } else decryptFields(doc, fields);
    }
  };
  schema.post(["find", "findOne", "findOneAndUpdate"], function (res) {
    open(res);
  });
  schema.post("save", function () {
    open(this);
  });
}
