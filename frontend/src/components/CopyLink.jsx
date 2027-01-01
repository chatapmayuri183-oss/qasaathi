import { Link2 } from 'lucide-react';
import { useUi } from './ui.jsx';

/** Copies the address of one item, so it can be pasted in a chat or an email. */
export default function CopyLink({ path, text = 'Copy link' }) {
  const { toast } = useUi();
  const url = `${window.location.origin}${path}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { toast(`Copy this link: ${url}`); }
  };
  return <button type="button" className="btn-ghost btn-sm" onClick={copy}><Link2 size={14} />{text}</button>;
}
