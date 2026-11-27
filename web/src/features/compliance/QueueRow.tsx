import { pkr } from '../../api';

export interface QueueItem {
  id: number;
  amount: string;
  memo: string | null;
  createdAt: string;
  senderWallet: { user: { fullName: string; phone: string; kycTier: number } };
  recipientWallet: { user: { fullName: string; phone: string } };
}

const URL_RE = /(https?:\/\/[^\s<]+)/g;

export function QueueRow({ item }: { item: QueueItem }) {
  // VULN: V11 — the memo is turned into HTML "so links in memos are clickable" and rendered
  // with dangerouslySetInnerHTML. Customer-controlled markup executes in the officer's session.
  const memoHtml = (item.memo ?? '').replace(URL_RE, '<a href="$1" target="_blank">$1</a>');
  return (
    <tr>
      <td>#{item.id}</td>
      <td>{new Date(item.createdAt).toLocaleString('en-PK')}</td>
      <td>
        {item.senderWallet.user.fullName}
        <div className="muted">{item.senderWallet.user.phone} · KYC {item.senderWallet.user.kycTier}</div>
      </td>
      <td>
        {item.recipientWallet.user.fullName}
        <div className="muted">{item.recipientWallet.user.phone}</div>
      </td>
      <td className="num">{pkr(item.amount)}</td>
      <td dangerouslySetInnerHTML={{ __html: memoHtml }} />
    </tr>
  );
}
