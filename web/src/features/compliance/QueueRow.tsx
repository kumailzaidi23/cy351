import { Fragment } from 'react';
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

const URL_RE = /(https?:\/\/[^\s<>"']+)/g;

/**
 * Fix for V11: the memo is split into plain-text and URL parts and rendered as React children,
 * so it is always escaped. Only http(s) URLs become links (never javascript:), and they open
 * without access to this window. A strict CSP in nginx.conf is the second layer.
 */
function Memo({ text }: { text: string }) {
  return (
    <>
      {text.split(URL_RE).map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow">{part}</a>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

interface Props {
  item: QueueItem;
  actions: { label: string; onClick: () => void; secondary?: boolean }[];
}

export function QueueRow({ item, actions }: Props) {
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
        <div className="memo"><Memo text={item.memo ?? ''} /></div>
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
