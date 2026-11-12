import { CertificatePage } from './certificates/CertificatePage';

/** Transfer Certificates: requests, approvals and issued TCs. */
export function TransferCertificate() {
  return <CertificatePage kind="tc" title="Transfer Certificate" />;
}
