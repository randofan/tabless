import { useEffect, useRef } from "react";
import type { Proposal } from "@tabless/contracts";

export function ApprovalBar({ proposal, onApprove, onCancel, focus = true }: { proposal: Proposal; onApprove: () => void; onCancel: () => void; focus?: boolean }) {
  const approve = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (focus) approve.current?.focus(); }, [proposal.proposalId, focus]);
  return (
    <div className="approval paper" role="dialog" aria-label={proposal.question} onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}>
      <div>
        <p className="title">{proposal.question}</p>
        <dl className="preview small">{proposal.fields.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
      </div>
      <div className="approval-actions">
        <button className="btn btn-secondary button" onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary button" ref={approve} onClick={onApprove}>Approve</button>
      </div>
    </div>
  );
}
