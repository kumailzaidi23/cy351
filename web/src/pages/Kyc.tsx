import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';

interface Doc {
  id: number;
  docType: string;
  cnicNumber: string;
  originalName: string;
  status: string;
  reviewReason: string | null;
  createdAt: string;
}

const TYPES = ['CNIC_FRONT', 'CNIC_BACK', 'SELFIE', 'UTILITY_BILL'];

export function KycPage() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [docType, setDocType] = useState(TYPES[0]);
  const [cnicNumber, setCnic] = useState('');
  const [issueDate, setIssueDate] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = () => api<{ documents: Doc[] }>('/kyc/documents').then((r) => setDocs(r.documents)).catch((e: Error) => setError(e.message));
  useEffect(() => void load(), []);

  async function upload(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError('');
    setMsg('');
    const form = new FormData();
    form.append('docType', docType);
    form.append('cnicNumber', cnicNumber);
    if (issueDate) form.append('issueDate', issueDate);
    form.append('file', file);
    const res = await fetch('/api/v1/kyc/documents', { method: 'POST', body: form, credentials: 'include' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error ?? 'Upload failed');
      return;
    }
    setMsg('Uploaded. A compliance officer will review it.');
    void load();
  }

  return (
    <section className="narrow">
      <h1>Identity verification (KYC)</h1>
      <p className="muted">Upload your CNIC (front and back) and a selfie to reach tier 2 (PKR 500,000 a day).</p>
      <form onSubmit={upload}>
        <label>Document<select value={docType} onChange={(e) => setDocType(e.target.value)}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label>CNIC number<input value={cnicNumber} onChange={(e) => setCnic(e.target.value)} placeholder="35202-1234567-1" required /></label>
        <label>Issue date<input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></label>
        <label>File (JPG, PNG or PDF)<input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required /></label>
        <button>Upload</button>
      </form>
      {msg && <p className="ok">{msg}</p>}
      {error && <p className="error">{error}</p>}
      <h2>My documents</h2>
      <div className="table-scroll"><table>
        <thead><tr><th>Type</th><th>File</th><th>Status</th><th>Uploaded</th></tr></thead>
        <tbody>
          {docs.map((d) => (
            <tr key={d.id}>
              <td>{d.docType}</td>
              <td><a href={`/api/v1/kyc/documents/${d.id}/file`} target="_blank" rel="noreferrer">{d.originalName}</a></td>
              <td>{d.status}{d.reviewReason && <div className="muted">{d.reviewReason}</div>}</td>
              <td>{new Date(d.createdAt).toLocaleDateString('en-PK')}</td>
            </tr>
          ))}
          {docs.length === 0 && <tr><td colSpan={4} className="muted">No documents yet.</td></tr>}
        </tbody>
      </table></div>
    </section>
  );
}
