import { useEffect, useRef, useState, type RefObject } from "react";
import { X } from "lucide-react";
import type { CardState, InboxItem } from "@tabless/contracts";
import { Choice, Line, type Answer } from "./Inbox.tsx";

const STAY = 9000;

/** The top line of the inbox, on its own, for when the inbox is scrolled away or covered. It adds nothing: closing it leaves the line where it was. */
export function PeekLine({ item, onFollow, onAnswer, onClose }: { item: InboxItem; onFollow: (cardId: string) => void; onAnswer: Answer; onClose: () => void }) {
  return (
    <section className="peek-line" aria-label="New in your inbox" data-site={item.colour}>
      <p className="clip"><Line item={item} onFollow={onFollow} />{!item.choice && <span className="small muted">{item.detail}</span>}</p>
      <Choice item={item} onAnswer={onAnswer} />
      <button className="icon-btn" aria-label="Leave it in the inbox" onClick={onClose}><X strokeWidth={1.5} /></button>
    </section>
  );
}

export function Peek({ ready, items, cards, inbox, covered, onFollow, onAnswer }: { ready: boolean; items: InboxItem[]; cards: Record<string, CardState>; inbox: RefObject<HTMLElement | null>; covered: boolean; onFollow: (cardId: string) => void; onAnswer: Answer }) {
  const item = items.filter((i) => i.newAt && !i.done && cards[i.cardId]).sort((a, b) => b.newAt! - a.newAt!)[0];
  const id = item ? `${item.cardId} ${item.newAt}` : null;
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!inbox.current || typeof IntersectionObserver === "undefined") return;
    // New lines go to the top of the inbox, so its first part is what has to be in sight.
    const o = new IntersectionObserver(([e]) => setAway(!e!.isIntersecting), { rootMargin: "-8px 0px 0px" });
    o.observe(inbox.current.querySelector(".inbox-head") ?? inbox.current);
    return () => o.disconnect();
  }, [inbox]);
  const hidden = covered || away;

  /** The last one that was shown in full, or closed. Each arrival peeks once. */
  const [over, setOver] = useState<string | null>(null);
  const showing = !!id && hidden && over !== id, waits = !!item?.choice;
  const first = useRef(true);
  useEffect(() => {
    // What was already there when the page opened isn't arriving now, unless it's a question.
    if (first.current && ready) { first.current = false; if (id && !waits) setOver(id); }
  }, [ready, id, waits]);
  useEffect(() => { if (id && !hidden && !waits) setOver(id); }, [id, hidden, waits]);
  useEffect(() => {
    if (!showing || waits) return;
    const t = setTimeout(() => setOver(id), STAY);
    return () => clearTimeout(t);
  }, [showing, waits, id]);
  return (
    <>
      <p className="sr" role="status">{item && over !== id ? `${item.text}. ${item.detail}. ${item.choice?.question ?? ""}` : ""}</p>
      {showing && <PeekLine key={id} item={item!} onFollow={(c) => { setOver(id); onFollow(c); }} onAnswer={onAnswer} onClose={() => setOver(id)} />}
    </>
  );
}
