import { pkr } from '../../api';

export interface QueueItem {
  id: number;
  amount: string;
  memo: string | null;
  createdAt: string;
  disputeReason?: string | null;
  senderWallet: { user: { id: number; fullName: string; phone: string; kycTier: number } };
  recipientWallet: { user: { id: number; fullName: string; phone: string } };
}

const URL_RE = /(https?:\/\/[^\s<]+)/g;

interface Props {
  item: QueueItem;
  actions: { label: string; onClick: () => void; secondary?: boolean }[];
}

export function QueueRow({ item, actions }: Props) {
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
      <td>
        <div dangerouslySetInnerHTML={{ __html: memoHtml }} />
        {item.disputeReason && <div className="muted">Dispute: {item.disputeReason}</div>}
      </td>
      <td className="actions">
        {actions.map((a) => (
          <button key={a.label} className={a.secondary ? 'secondary' : undefined} onClick={a.onClick}>{a.label}</button>
        ))}
      </td>
    </tr>
  );
}
