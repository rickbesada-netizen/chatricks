import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { getClient, listInvites, recordInvite } from "@/lib/db";
import { gmailForClient } from "@/lib/google";

export const runtime = "nodejs";
export const maxDuration = 60;

// Emails each client their personal connect link, sent FROM one of your
// connected Gmail accounts (e.g. your own). They click the button in the
// email, press Allow on Google's screen, and appear in the dashboard.

const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

function originFrom(req: Request): string {
  const h = req.headers;
  const host = h.get("x-forwarded-host") || h.get("host");
  const proto = h.get("x-forwarded-proto") || "https";
  return `${proto}://${host}`;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string)
  );
}

// RFC 2047 so names/subjects with any characters survive.
function encWord(s: string): string {
  return /^[\x20-\x7e]*$/.test(s)
    ? s
    : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`;
}

function buildInvite(opts: {
  fromEmail: string;
  fromName: string | null;
  to: string;
  clientName: string;
  link: string;
  note?: string;
}): string {
  const first = (opts.clientName || "").split(/\s+/)[0] || "there";
  const sender = opts.fromName || opts.fromEmail;
  const senderFirst = (opts.fromName || "").split(/\s+/)[0] || sender;
  const subject = `Quick one from ${senderFirst} – connecting your email`;
  const note = (opts.note || "").trim();

  const text = [
    `Hi ${first},`,
    "",
    note ||
      "So I can manage your emails for you, please click the link below and press \"Allow\" on Google's screen. It takes about 20 seconds.",
    "",
    opts.link,
    "",
    "Google never shows me your password, and you can remove access any time at myaccount.google.com/permissions.",
    "",
    "Thanks!",
    sender,
  ].join("\r\n");

  const html = `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1d2330">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" style="max-width:480px;background:#fff;border-radius:12px;padding:28px" cellpadding="0" cellspacing="0"><tr><td>
<p style="font-size:16px;margin:0 0 14px">Hi ${esc(first)},</p>
<p style="font-size:15px;line-height:1.5;margin:0 0 22px">${esc(
    note ||
      "So I can manage your emails for you, please tap the button below and press \u201cAllow\u201d on Google\u2019s screen. It takes about 20 seconds."
  ).replace(/\n/g, "<br>")}</p>
<p style="margin:0 0 22px;text-align:center"><a href="${esc(opts.link)}" style="display:inline-block;background:#4f6bff;color:#fff;text-decoration:none;font-weight:bold;font-size:16px;padding:14px 26px;border-radius:10px">Connect my inbox</a></p>
<p style="font-size:12px;color:#6b7280;line-height:1.5;margin:0 0 6px">Google never shows me your password, and you can remove access any time at myaccount.google.com/permissions.</p>
<p style="font-size:12px;color:#6b7280;margin:0">Button not working? Copy this link: <br><a href="${esc(opts.link)}" style="color:#4f6bff;word-break:break-all">${esc(opts.link)}</a></p>
<p style="font-size:15px;margin:22px 0 0">Thanks!<br>${esc(sender)}</p>
</td></tr></table></td></tr></table></body></html>`;

  const boundary = "chatricks_" + Math.random().toString(36).slice(2);
  const fromHeader = opts.fromName
    ? `${encWord(opts.fromName)} <${opts.fromEmail}>`
    : opts.fromEmail;
  const lines = [
    `From: ${fromHeader}`,
    `To: ${opts.to}`,
    `Subject: ${encWord(subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(text, "utf8").toString("base64"),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(html, "utf8").toString("base64"),
    `--${boundary}--`,
    "",
  ];
  return Buffer.from(lines.join("\r\n"))
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// GET /api/invite            -> invite history
// GET /api/invite?check=1    -> also checks each invite's delivery: is it in the
//   sender's Sent folder, and did a "Delivery Status Notification" bounce come back?
export async function GET(req: Request) {
  if (!isAuthed()) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const check = new URL(req.url).searchParams.get("check") === "1";
  const rows = await listInvites();

  const delivery: Record<string, { status: string; detail?: string }> = {};
  if (check) {
    const recent = rows.filter((r) => Date.now() - Number(r.sent_at) < 14 * 864e5).slice(0, 40);
    const bySender = new Map<string, typeof recent>();
    for (const r of recent) {
      if (!r.sender_id) continue;
      bySender.set(r.sender_id, [...(bySender.get(r.sender_id) || []), r]);
    }
    for (const [senderId, list] of bySender) {
      let gmail;
      try {
        gmail = await gmailForClient(senderId);
      } catch {
        for (const r of list) delivery[r.email] = { status: "unknown", detail: "Sending account unavailable" };
        continue;
      }
      for (const r of list) {
        try {
          const after = Math.floor(Number(r.sent_at) / 1000) - 60;
          const bounce = await gmail.users.messages.list({
            userId: "me",
            maxResults: 1,
            q: `from:(mailer-daemon OR postmaster) "${r.email}" after:${after}`,
          });
          if (bounce.data.messages?.length) {
            const m = await gmail.users.messages.get({
              userId: "me",
              id: bounce.data.messages[0].id!,
              format: "metadata",
            });
            delivery[r.email] = {
              status: "bounced",
              detail: (m.data.snippet || "The email was rejected").slice(0, 180),
            };
            continue;
          }
          if (r.message_id) {
            const m = await gmail.users.messages
              .get({ userId: "me", id: r.message_id, format: "minimal" })
              .catch(() => null);
            delivery[r.email] = m?.data.labelIds?.includes("SENT")
              ? { status: "sent", detail: "Left your Gmail with no bounce — if they can't see it, it's in their Spam or Promotions" }
              : { status: "unknown", detail: "Not found in the Sent folder" };
          } else {
            delivery[r.email] = { status: "sent", detail: "No bounce received" };
          }
        } catch (e: any) {
          delivery[r.email] = { status: "unknown", detail: e.message };
        }
      }
    }
  }

  const invites = rows.map((i) => ({
    email: i.email,
    name: i.name,
    senderId: i.sender_id,
    sentAt: Number(i.sent_at),
    sentCount: i.sent_count,
    delivery: delivery[i.email] || null,
  }));
  return NextResponse.json({ invites });
}

// POST /api/invite { senderId, invites: [{ name, email }], note? }
export async function POST(req: Request) {
  if (!isAuthed()) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const b = await req.json().catch(() => null);
  const list: { name?: string; email?: string }[] = Array.isArray(b?.invites) ? b.invites : [];
  if (!b?.senderId || list.length === 0) {
    return NextResponse.json({ error: "senderId and invites are required" }, { status: 400 });
  }
  if (list.length > 100) {
    return NextResponse.json({ error: "Send at most 100 invites at once" }, { status: 400 });
  }

  const sender = await getClient(b.senderId);
  if (!sender) return NextResponse.json({ error: "Unknown sending account" }, { status: 404 });

  let gmail;
  try {
    gmail = await gmailForClient(b.senderId);
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Sender unavailable" }, { status: 500 });
  }

  const origin = originFrom(req);
  const results: { email: string; ok: boolean; error?: string }[] = [];

  for (const item of list) {
    const email = (item.email || "").trim();
    const name = (item.name || "").trim() || email;
    if (!EMAIL_RE.test(email)) {
      results.push({ email, ok: false, error: "Not a valid email address" });
      continue;
    }
    const q = new URLSearchParams({ label: name, hint: email });
    const link = `${origin}/api/auth/connect?${q.toString()}`;
    try {
      const raw = buildInvite({
        fromEmail: sender.email,
        fromName: sender.name,
        to: email,
        clientName: name,
        link,
        note: typeof b.note === "string" ? b.note : undefined,
      });
      const { data } = await gmail.users.messages.send({ userId: "me", requestBody: { raw } });
      await recordInvite({ email, name, sender_id: sender.id, message_id: data.id || null });
      results.push({ email, ok: true });
    } catch (e: any) {
      results.push({ email, ok: false, error: e.message || "Send failed" });
    }
  }

  return NextResponse.json({
    sent: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
  });
}
