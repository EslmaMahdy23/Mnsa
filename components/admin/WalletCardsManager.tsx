"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { adminErrorMessage } from "@/lib/admin";
import { fmtMoney } from "@/lib/wallet";
import "./wallet-cards.css";

type WalletCard = {
  card_id: string;
  generated_code: string | null;
  card_amount: number;
  max_uses: number;
  used_count: number;
  created_at: string;
};
const PAGE_SIZE = 50;

export default function WalletCardsManager() {
  const [amount, setAmount] = useState("");
  const [count, setCount] = useState("1");
  const [maxUses, setMaxUses] = useState("1");
  const [cards, setCards] = useState<WalletCard[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [historyOffset, setHistoryOffset] = useState(0);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadHistory = useCallback(async (offset = 0, append = false) => {
    if (append) setHistoryLoadingMore(true);
    else setHistoryLoading(true);
    const { data, error: historyError } = await supabase.rpc("admin_list_wallet_cards", {
      p_limit: PAGE_SIZE,
      p_offset: offset,
    });
    if (historyError) {
      console.error("wallet card history load failed:", historyError);
      setError(historyError.code === "PGRST202"
        ? "شغّل ملف supabase/90_wallet_card_history.sql في Supabase عشان سجل الأكواد يشتغل."
        : adminErrorMessage(historyError, "تعذر تحميل سجل أكواد الشحن."));
      setHistoryLoading(false);
      setHistoryLoadingMore(false);
      return;
    }
    const rows = (data ?? []) as WalletCard[];
    setCards((current) => append ? [...current, ...rows] : rows);
    setHistoryOffset(offset + rows.length);
    setHistoryHasMore(rows.length === PAGE_SIZE);
    setHistoryLoading(false);
    setHistoryLoadingMore(false);
  }, []);

  useEffect(() => { void loadHistory(); }, [loadHistory]);

  async function generate(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");

    const parsedAmount = Number(amount);
    const parsedCount = Number(count);
    const parsedMaxUses = Number(maxUses);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 20000) {
      setError("اكتب قيمة الكارت من 1 إلى 20,000 جنيه.");
      return;
    }
    if (!Number.isInteger(parsedCount) || parsedCount < 1 || parsedCount > 500) {
      setError("عدد الكروت لازم يكون من 1 إلى 500.");
      return;
    }
    if (!Number.isInteger(parsedMaxUses) || parsedMaxUses < 1 || parsedMaxUses > 500) {
      setError("عدد مرات استخدام الكود لازم يكون من 1 إلى 500.");
      return;
    }

    setBusy(true);
    const { data, error: rpcError } = await supabase.rpc("admin_generate_wallet_cards", {
      p_amount: parsedAmount,
      p_count: parsedCount,
      p_max_uses: parsedMaxUses,
    });
    setBusy(false);
    if (rpcError) {
      console.error("wallet card generation failed:", rpcError);
      setError(rpcError.code === "PGRST202"
        ? "شغّل ملف supabase/90_wallet_card_history.sql في Supabase الأول."
        : adminErrorMessage(rpcError, "مقدرناش نولّد الكروت، جرّب تاني."));
      return;
    }

    const generatedCount = Array.isArray(data) ? data.length : 0;
    await loadHistory();
    setAmount("");
    setNotice(`تم إنشاء ${generatedCount.toLocaleString("en-US")} كود وحفظه في سجل الأكواد.`);
  }

  async function copyAll() {
    try {
      const codes = cards.map((card) => card.generated_code).filter((code): code is string => Boolean(code));
      await navigator.clipboard.writeText(codes.join("\n"));
      setNotice("تم نسخ الأكواد.");
    } catch {
      setError("النسخ التلقائي مش متاح. حدّد الأكواد وانسخها يدويًا.");
    }
  }

  async function copyOne(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setNotice("تم نسخ الكود.");
    } catch {
      setError("النسخ التلقائي مش متاح. حدّد الكود وانسخه يدويًا.");
    }
  }

  return (
    <div className="wallet-cards-admin" dir="rtl">
      <header className="wallet-cards-intro">
        <span><i className="fa-solid fa-ticket-simple" /></span>
        <div><h1>كروت شحن المحفظة</h1><p>ولّد أكوادًا من 11 رقمًا، وكل كود يُستخدم مرة واحدة لإضافة قيمته لرصيد الطالب.</p></div>
      </header>

      {error && <p className="msg-error" role="alert">{error}</p>}
      {notice && <p className="wallet-cards-notice"><i className="fa-solid fa-circle-info" /> {notice}</p>}

      <form className="card wallet-cards-form" onSubmit={generate}>
        <label>قيمة الكارت بالجنيه
          <input type="number" min="1" max="20000" step="0.01" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="مثال: 100" />
        </label>
        <label>عدد الكروت
          <input type="number" min="1" max="500" step="1" inputMode="numeric" value={count} onChange={(event) => setCount(event.target.value)} />
        </label>
        <label>مرات استخدام كل كود
          <input type="number" min="1" max="500" step="1" inputMode="numeric" value={maxUses} onChange={(event) => setMaxUses(event.target.value)} />
          <small>كل طالب يقدر يستخدم نفس الكود مرة واحدة.</small>
        </label>
        <button className="btn" disabled={busy}>{busy ? "جارٍ توليد الأكواد..." : <><i className="fa-solid fa-wand-magic-sparkles" /> توليد الكروت</>}</button>
      </form>

      <section className="wallet-cards-results">
        <div className="wallet-cards-results-head"><div><h2>سجل أكواد الشحن</h2><p>الأكواد محفوظة ومشفّرة، وتقدر ترجع لها بعد تحديث الصفحة.</p></div>{cards.some((card) => card.generated_code) && <button type="button" className="btn btn-outline btn-sm" onClick={() => void copyAll()}><i className="fa-regular fa-copy" /> نسخ الأكواد الظاهرة</button>}</div>
        {historyLoading ? <p className="wallet-cards-history-state"><i className="fa-solid fa-circle-notch fa-spin" /> جارٍ تحميل سجل الأكواد...</p>
          : cards.length === 0 ? <p className="wallet-cards-history-state">لسه مفيش أكواد شحن متولدة.</p>
          : <div className="wallet-cards-grid">
            {cards.map((card) => <article className="card wallet-card-code" key={card.card_id}>
              <div className="wallet-card-code-main">
                {card.generated_code ? <><code dir="ltr">{card.generated_code}</code><button type="button" className="wallet-card-copy" onClick={() => void copyOne(card.generated_code!)}><i className="fa-regular fa-copy" /> نسخ</button></> : <code className="wallet-card-unavailable">كود قديم غير قابل للاسترجاع</code>}
                <small>{fmtMoney(Number(card.card_amount))} <span>·</span> {new Date(card.created_at).toLocaleDateString("ar-EG", { dateStyle: "medium" })}</small>
              </div>
              <span className={`wallet-card-usage${card.used_count >= card.max_uses ? " is-exhausted" : ""}`}>{card.used_count.toLocaleString("en-US")}/{card.max_uses.toLocaleString("en-US")} استخدام</span>
            </article>)}
          </div>}
        {historyHasMore && <button type="button" className="btn btn-outline btn-sm wallet-cards-history-more" disabled={historyLoadingMore} onClick={() => void loadHistory(historyOffset, true)}>{historyLoadingMore ? "جارٍ التحميل..." : "تحميل أكواد أقدم"}</button>}
        <p className="wallet-cards-warning"><i className="fa-solid fa-shield-halved" /> الأكواد الجديدة تظهر للأدمن فقط. الأكواد القديمة التي اتولدت قبل تحديث سجل التشفير تفضل صالحة للشحن، لكن لا يمكن استرجاع نصّها.</p>
      </section>
    </div>
  );
}
