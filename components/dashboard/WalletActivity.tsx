"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { fmtMoney } from "@/lib/wallet";
import { useProfile } from "@/components/dashboard/ProfileContext";

type LedgerRow = {
  id: string;
  amount: number;
  kind: "topup" | "purchase" | "adjustment";
  topup_id: string | null;
  note: string | null;
  created_at: string;
};

type TopupRow = {
  id: string;
  serial: number;
  amount: number;
  approved_amount: number | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
};

type Offsets = { ledger: number; requests: number };
const PAGE_SIZE = 50;

type Activity = {
  id: string;
  reference: string;
  title: string;
  amount: number;
  occurredAt: string;
  status: "completed" | "pending" | "rejected";
};

const money = (amount: number) => `${amount > 0 ? "+" : "−"}${fmtMoney(Math.abs(amount))}`;
const dateTime = (value: string) => new Intl.DateTimeFormat("ar-EG", {
  dateStyle: "medium",
  timeStyle: "short",
}).format(new Date(value));

function operationTitle(row: LedgerRow) {
  if (row.kind === "purchase") return "شراء كورس";
  if (row.kind === "topup") return "شحن رصيد";
  const note = row.note ?? "";
  if (/استرداد|استرجاع|refund/i.test(note)) return "استرجاع رصيد";
  if (/شحن|كود|إضافة|اضافة/i.test(note) && row.amount > 0) return "إضافة رصيد";
  return row.amount > 0 ? "إضافة رصيد" : "خصم من الرصيد";
}

export default function WalletActivity() {
  const profile = useProfile();
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [offsets, setOffsets] = useState<Offsets>({ ledger: 0, requests: 0 });
  const [error, setError] = useState("");

  const loadPage = useCallback(async (pageOffsets: Offsets, append: boolean) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError("");

    const [ledgerResult, topupsResult] = await Promise.all([
      supabase
        .from("wallet_transactions")
        .select("id, amount, kind, topup_id, note, created_at")
        .eq("user_id", profile.id)
        .order("created_at", { ascending: false })
        .range(pageOffsets.ledger, pageOffsets.ledger + PAGE_SIZE - 1),
      supabase
        .from("wallet_topups")
        .select("id, serial, amount, status, created_at")
        .eq("user_id", profile.id)
        .in("status", ["pending", "rejected"])
        .order("created_at", { ascending: false })
        .range(pageOffsets.requests, pageOffsets.requests + PAGE_SIZE - 1),
    ]);

    if (ledgerResult.error || topupsResult.error) {
      console.error("wallet activity load failed:", ledgerResult.error ?? topupsResult.error);
      setError("تعذر تحميل سجل المحفظة. حدّث الصفحة وحاول مرة أخرى.");
      setLoading(false);
      setLoadingMore(false);
      return;
    }

    const ledger = (ledgerResult.data ?? []) as LedgerRow[];
    const topups = (topupsResult.data ?? []) as TopupRow[];
    const settledTopups = new Set(ledger.map((row) => row.topup_id).filter(Boolean));
    const linkedTopupIds = ledger.map((row) => row.topup_id).filter((id): id is string => Boolean(id));
    const linkedTopupsResult = linkedTopupIds.length
      ? await supabase.from("wallet_topups").select("id, serial").in("id", linkedTopupIds)
      : { data: [], error: null };
    if (linkedTopupsResult.error) {
      console.error("wallet topup references load failed:", linkedTopupsResult.error);
    }
    const topupSerials = new Map((linkedTopupsResult.data ?? []).map((row) => [row.id, row.serial]));

    const entries: Activity[] = [
      ...ledger.map((row) => {
        const serial = row.topup_id ? topupSerials.get(row.topup_id) : undefined;
        return {
          id: `tx-${row.id}`,
          reference: serial ? `SH-${serial}` : `TX-${row.id.slice(0, 8).toUpperCase()}`,
          title: operationTitle(row),
          amount: Number(row.amount),
          occurredAt: row.created_at,
          status: "completed" as const,
        };
      }),
      ...topups
        .filter((topup) => !settledTopups.has(topup.id))
        .map((topup) => ({
          id: `request-${topup.id}`,
          reference: `SH-${topup.serial}`,
          title: "طلب شحن رصيد",
          amount: Number(topup.amount),
          occurredAt: topup.created_at,
          status: topup.status === "pending" ? "pending" as const : "rejected" as const,
        })),
    ];

    entries.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
    setActivities((current) => {
      const next = append ? [...current, ...entries] : entries;
      next.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
      return next;
    });
    const nextOffsets = {
      ledger: pageOffsets.ledger + ledger.length,
      requests: pageOffsets.requests + topups.length,
    };
    setOffsets(nextOffsets);
    setHasMore(ledger.length === PAGE_SIZE || topups.length === PAGE_SIZE);
    setLoading(false);
    setLoadingMore(false);
  }, [profile.id]);

  useEffect(() => { void loadPage({ ledger: 0, requests: 0 }, false); }, [loadPage]);

  const totals = useMemo(() => ({
    count: activities.length,
    incoming: activities.filter((item) => item.status === "completed" && item.amount > 0).length,
    outgoing: activities.filter((item) => item.status === "completed" && item.amount < 0).length,
  }), [activities]);

  return (
    <details className="wallet-activity" open dir="rtl">
      <summary className="wallet-activity-head">
        <div className="wallet-activity-heading">
          <span className="wallet-activity-icon"><i className="fa-solid fa-arrow-right-arrow-left" aria-hidden="true" /></span>
          <div>
            <span className="wallet-activity-eyebrow">حركة رصيدك موثقة</span>
            <h2 id="wallet-activity-title">سجل عمليات المحفظة</h2>
            <p>الشحن والخصم والاسترجاع، مع رقم العملية وتاريخها وحالتها.</p>
          </div>
        </div>
        <div className="wallet-activity-stats" aria-label="ملخص العمليات">
          <span><b>{totals.count.toLocaleString("en-US")}</b> عملية</span>
          <span><b>{totals.incoming.toLocaleString("en-US")}</b> إضافة</span>
          <span><b>{totals.outgoing.toLocaleString("en-US")}</b> خصم</span>
        </div>
        <i className="fa-solid fa-chevron-down wallet-activity-toggle" aria-hidden="true" />
      </summary>

      <div className="wallet-activity-body">
      {error ? (
        <div className="wallet-activity-message is-error" role="alert">
          <span>{error}</span><button type="button" onClick={() => void loadPage({ ledger: 0, requests: 0 }, false)}>إعادة المحاولة</button>
        </div>
      ) : loading ? (
        <div className="wallet-activity-message"><i className="fa-solid fa-circle-notch fa-spin" /> جارٍ تحميل العمليات...</div>
      ) : activities.length === 0 ? (
        <div className="wallet-activity-empty">
          <span><i className="fa-solid fa-receipt" aria-hidden="true" /></span>
          <b>لسه مفيش عمليات على المحفظة</b>
          <p>أي شحن أو شراء أو تعديل للرصيد هيظهر هنا بالتفاصيل.</p>
        </div>
      ) : (
        <>
          <div className="wallet-activity-table-wrap">
            <table className="wallet-activity-table">
              <thead><tr><th>العملية</th><th>رقم العملية</th><th>التاريخ والوقت</th><th>المبلغ</th><th>الحالة</th></tr></thead>
              <tbody>{activities.map((item) => (
                <tr key={item.id}>
                  <td><span className={`wallet-activity-type ${item.amount < 0 ? "is-debit" : "is-credit"}`}>
                    <i className={`fa-solid ${item.amount < 0 ? "fa-arrow-up" : "fa-arrow-down"}`} aria-hidden="true" />
                    {item.title}
                  </span></td>
                  <td><bdi className="wallet-activity-reference" dir="ltr">{item.reference}</bdi></td>
                  <td><time dateTime={item.occurredAt}>{dateTime(item.occurredAt)}</time></td>
                  <td><strong className={`wallet-activity-amount ${item.amount < 0 ? "is-debit" : "is-credit"}`} dir="ltr">{money(item.amount)}</strong></td>
                  <td><span className={`wallet-activity-status is-${item.status}`}>
                    <i className={`fa-solid ${item.status === "completed" ? "fa-circle-check" : item.status === "pending" ? "fa-clock" : "fa-circle-xmark"}`} aria-hidden="true" />
                    {item.status === "completed" ? "مكتملة" : item.status === "pending" ? "قيد المراجعة" : "مرفوضة"}
                  </span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="wallet-activity-cards">
            {activities.map((item) => (
              <article className="wallet-activity-card" key={item.id}>
                <div className="wallet-activity-card-top">
                  <span className={`wallet-activity-type ${item.amount < 0 ? "is-debit" : "is-credit"}`}>
                    <i className={`fa-solid ${item.amount < 0 ? "fa-arrow-up" : "fa-arrow-down"}`} aria-hidden="true" /> {item.title}
                  </span>
                  <span className={`wallet-activity-status is-${item.status}`}>
                    <i className={`fa-solid ${item.status === "completed" ? "fa-circle-check" : item.status === "pending" ? "fa-clock" : "fa-circle-xmark"}`} aria-hidden="true" />
                    {item.status === "completed" ? "مكتملة" : item.status === "pending" ? "قيد المراجعة" : "مرفوضة"}
                  </span>
                </div>
                <div className="wallet-activity-card-bottom">
                  <span><small>رقم العملية</small><bdi dir="ltr">{item.reference}</bdi></span>
                  <span><small>التاريخ</small><time dateTime={item.occurredAt}>{dateTime(item.occurredAt)}</time></span>
                  <strong className={`wallet-activity-amount ${item.amount < 0 ? "is-debit" : "is-credit"}`} dir="ltr">{money(item.amount)}</strong>
                </div>
              </article>
            ))}
          </div>
          <p className="wallet-activity-footnote"><i className="fa-solid fa-shield-halved" aria-hidden="true" /> كل عملية مكتملة هنا مسجلة على حركة رصيد المحفظة.</p>
          {hasMore && <button className="wallet-activity-more" type="button" disabled={loadingMore} onClick={() => void loadPage(offsets, true)}>
            {loadingMore ? <><i className="fa-solid fa-circle-notch fa-spin" /> جارٍ تحميل عمليات أقدم...</> : <><i className="fa-solid fa-chevron-down" /> عرض عمليات أقدم</>}
          </button>}
        </>
      )}
      </div>
    </details>
  );
}
