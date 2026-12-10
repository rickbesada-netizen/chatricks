"use client";

import { useCallback, useEffect, useState } from "react";

interface Client {
  id: string;
  email: string;
  name: string | null;
  connectedAt: number;
}
interface Message {
  clientId: string;
  clientEmail: string;
  id: string;
  threadId: string;
  messageId: string;
  from: string;
  subject: string;
  snippet: string;
  date: number;
  unread: boolean;
}

export default function Dashboard() {
  const [clients, setClients] = useState<Client[]>([]);
  const [selected, setSelected] = useState<string>("all");
  const [messages, setMessages] = useState<Message[]>([]);
  const [errors, setErrors] = useState<{ clientEmail: string; error: string }[]>([]);
  const [loading, setLoading] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [label, setLabel] = useState("");

  const [reply, setReply] = useState<Message | null>(null);

  const loadClients = useCallback(async () => {
    const res = await fetch("/api/clients");
    if (res.ok) setClients((await res.json()).clients);
  }, []);

  const loadMessages = useCallback(async (clientId: string) => {
    setLoading(true);
    const res = await fetch(`/api/messages?clientId=${encodeURIComponent(clientId)}`);
    if (res.ok) {
      const data = await res.json();
      setMessages(data.messages);
      setErrors(data.errors || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadClients();
  }, [loadClients]);
  useEffect(() => {
    loadMessages(selected);
  }, [selected, loadMessages]);

  async function logout() {
    await fetch("/api/login", { method: "DELETE" });
    window.location.href = "/login";
  }

  async function disconnect(id: string, email: string) {
    if (!confirm(`Disconnect ${email}? Ch@ricks will stop accessing this inbox.`)) return;
    await fetch("/api/clients", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    });
    await loadClients();
    if (selected === id) setSelected("all");
    else loadMessages(selected);
  }

  const connectLink =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/auth/connect${
          label ? `?label=${encodeURIComponent(label)}` : ""
        }`
      : "";

  return (
    <div className="layout">
      <aside className="sidebar">
        <h1 className="brand">
          Ch<span>@</span>ricks
        </h1>
        <button className="primary" style={{ width: "100%" }} onClick={() => setAddOpen(true)}>
          + Connect a client
        </button>
        <button style={{ width: "100%", marginTop: 8 }} onClick={() => setBulkOpen(true)}>
          ⚡ Connect many clients
        </button>
        <div style={{ height: 16 }} />
        <div
          className={`client-item ${selected === "all" ? "active" : ""}`}
          onClick={() => setSelected("all")}
        >
          <span>All inboxes</span>
          <span className="badge">{clients.length}</span>
        </div>
        {clients.map((c) => (
          <div
            key={c.id}
            className={`client-item ${selected === c.id ? "active" : ""}`}
            onClick={() => setSelected(c.id)}
            title={c.email}
          >
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {c.name || c.email}
            </span>
            <button
              className="danger"
              style={{ padding: "2px 6px", fontSize: 11 }}
              onClick={(e) => {
                e.stopPropagation();
                disconnect(c.id, c.email);
              }}
            >
              ✕
            </button>
          </div>
        ))}
      </aside>

      <main className="main">
        <div className="toolbar">
          <strong>
            {selected === "all"
              ? "All inboxes"
              : clients.find((c) => c.id === selected)?.email || ""}
          </strong>
          <span className="spacer" />
          <button onClick={() => loadMessages(selected)}>Refresh</button>
          <button onClick={logout}>Log out</button>
        </div>

        {clients.length === 0 && (
          <div className="card">
            <p>No clients connected yet.</p>
            <p className="muted">
              Click <b>Connect a client</b>, then send the generated link to your client.
              They click <b>Allow</b> once and their inbox appears here.
            </p>
          </div>
        )}

        {errors.map((e) => (
          <div key={e.clientEmail} className="card" style={{ borderColor: "var(--danger)" }}>
            <b>{e.clientEmail}</b>: {e.error}
            <div className="muted" style={{ fontSize: 12 }}>
              If this says the token is invalid, the client may need to re-connect.
            </div>
          </div>
        ))}

        {loading && <p className="muted">Loading…</p>}

        {!loading &&
          messages.map((m) => (
            <div key={`${m.clientId}:${m.id}`} className={`card ${m.unread ? "unread" : ""}`}>
              <div className="row">
                <div className="muted" style={{ fontSize: 13 }}>{m.from}</div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  {selected === "all" && <span className="badge">{m.clientEmail}</span>}
                  <span className="muted" style={{ fontSize: 12 }}>
                    {new Date(m.date).toLocaleString()}
                  </span>
                </div>
              </div>
              <div className="subject">{m.subject}</div>
              <div className="snippet">{m.snippet}</div>
              <div style={{ marginTop: 10 }}>
                <button onClick={() => setReply(m)}>Reply</button>
              </div>
            </div>
          ))}

        {!loading && clients.length > 0 && messages.length === 0 && (
          <p className="muted">No messages in the inbox(es).</p>
        )}
      </main>

      {addOpen && (
        <div className="modal-bg" onClick={() => setAddOpen(false)}>
          <div className="modal stack" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginTop: 0 }}>Connect a client</h2>
            <p className="muted">
              Optionally label who this is, then copy the link and send it to your client.
              When they click <b>Allow</b> on Google&apos;s screen, their inbox shows up here.
            </p>
            <input
              placeholder="Label (e.g. Jane's Plumbing) — optional"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <input readOnly value={connectLink} onFocus={(e) => e.target.select()} />
            <div style={{ display: "flex", gap: 8 }}>
              <button
                className="primary"
                onClick={() => {
                  navigator.clipboard?.writeText(connectLink);
                }}
              >
                Copy link
              </button>
              <a href={connectLink} target="_blank" rel="noreferrer">
                <button>Open it myself</button>
              </a>
              <span className="spacer" />
              <button onClick={() => setAddOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {bulkOpen && (
        <BulkConnectModal
          clients={clients}
          onRefresh={loadClients}
          onClose={() => {
            setBulkOpen(false);
            loadMessages(selected);
          }}
        />
      )}

      {reply && (
        <ReplyModal
          message={reply}
          onClose={() => setReply(null)}
          onSent={() => {
            setReply(null);
            loadMessages(selected);
          }}
        />
      )}
    </div>
  );
}

function ReplyModal({
  message,
  onClose,
  onSent,
}: {
  message: Message;
  onClose: () => void;
  onSent: () => void;
}) {
  // Parse a bare email out of a "Name <email>" From header.
  const to = (message.from.match(/<(.+?)>/)?.[1] || message.from).trim();
  const subject = message.subject.startsWith("Re:")
    ? message.subject
    : `Re: ${message.subject}`;
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function send() {
    setBusy(true);
    setErr("");
    const res = await fetch("/api/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        clientId: message.clientId,
        to,
        subject,
        body,
        threadId: message.threadId,
        inReplyTo: message.messageId || undefined,
        references: message.messageId || undefined,
      }),
    });
    setBusy(false);
    if (res.ok) onSent();
    else setErr((await res.json()).error || "Send failed");
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal stack" onClick={(e) => e.stopPropagation()}>
        <h2 style={{ marginTop: 0 }}>Reply</h2>
        <div className="muted" style={{ fontSize: 13 }}>
          From <b>{message.clientEmail}</b> → {to}
        </div>
        <input readOnly value={subject} />
        <textarea
          rows={8}
          autoFocus
          placeholder="Write your reply…"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        {err && <div style={{ color: "var(--danger)" }}>{err}</div>}
        <div style={{ display: "flex", gap: 8 }}>
          <button className="primary" disabled={busy || !body.trim()} onClick={send}>
            {busy ? "Sending…" : "Send on their behalf"}
          </button>
          <span className="spacer" />
          <button onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bulk connect: paste your whole client list once, get a personal link for
// each (pre-selecting their Google account), send them all in one go, and
// watch them tick to "Connected" live as each client clicks Allow.
// ---------------------------------------------------------------------------

interface BulkRow {
  name: string;
  email: string;
}

const BULK_KEY = "chatricks_bulk_list";

function parseList(text: string): BulkRow[] {
  const rows: BulkRow[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const email = (line.match(/[^\s,;<>]+@[^\s,;<>]+\.[^\s,;<>]+/) || [""])[0];
    let name = line
      .replace(email, "")
      .replace(/[<>]/g, "")
      .replace(/^[\s,;\-–:]+|[\s,;\-–:]+$/g, "")
      .trim();
    if (!name && !email) continue;
    rows.push({ name: name || email, email });
  }
  return rows;
}

function BulkConnectModal({
  clients,
  onRefresh,
  onClose,
}: {
  clients: Client[];
  onRefresh: () => Promise<void> | void;
  onClose: () => void;
}) {
  const [text, setText] = useState(() => {
    try {
      return localStorage.getItem(BULK_KEY) || "";
    } catch {
      return "";
    }
  });
  const [copied, setCopied] = useState("");

  useEffect(() => {
    try {
      localStorage.setItem(BULK_KEY, text);
    } catch {}
  }, [text]);

  // Poll for newly-connected clients while this window is open.
  useEffect(() => {
    const t = setInterval(() => onRefresh(), 5000);
    return () => clearInterval(t);
  }, [onRefresh]);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const rows = parseList(text);
  const connected = new Set(clients.map((c) => c.email.toLowerCase()));
  const isDone = (r: BulkRow) => !!r.email && connected.has(r.email.toLowerCase());
  const doneCount = rows.filter(isDone).length;

  const linkFor = (r: BulkRow) => {
    const q = new URLSearchParams();
    if (r.name) q.set("label", r.name);
    if (r.email) q.set("hint", r.email);
    return `${origin}/api/auth/connect?${q.toString()}`;
  };

  const universal = `${origin}/api/auth/connect`;

  const messageFor = (r: BulkRow) =>
    `Hi ${r.name.split(" ")[0]},\n\nSo I can manage your inbox for you, please click this link and press "Allow" on Google's screen (takes 20 seconds):\n\n${linkFor(
      r
    )}\n\nYou can remove access any time at myaccount.google.com/permissions.\n\nThanks!`;

  const copy = (value: string, key: string) => {
    navigator.clipboard?.writeText(value);
    setCopied(key);
    setTimeout(() => setCopied(""), 1500);
  };

  const pending = rows.filter((r) => !isDone(r));

  return (
    <div className="modal-bg" onClick={onClose}>
      <div
        className="modal stack"
        style={{ maxWidth: 760, width: "95vw", maxHeight: "90vh", overflow: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={{ marginTop: 0 }}>⚡ Connect many clients</h2>

        <div className="card" style={{ marginBottom: 0 }}>
          <b>Fastest: one link for everyone.</b>
          <div className="muted" style={{ fontSize: 13, margin: "4px 0 8px" }}>
            Send this same link to all clients at once (group text, BCC email). Each
            one shows up here under their Google name as soon as they click Allow.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input readOnly value={universal} onFocus={(e) => e.target.select()} />
            <button className="primary" onClick={() => copy(universal, "universal")}>
              {copied === "universal" ? "Copied ✓" : "Copy"}
            </button>
          </div>
        </div>

        <div>
          <b>Or paste your client list</b>{" "}
          <span className="muted" style={{ fontSize: 13 }}>
            — one per line, e.g. <code>Jane&apos;s Plumbing, jane@gmail.com</code>. Each
            gets a personal link that pre-selects their account and labels them.
          </span>
        </div>
        <textarea
          rows={5}
          placeholder={"Jane's Plumbing, jane@gmail.com\nBob Smith bob@outlook.com\nacme@gmail.com"}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />

        {rows.length > 0 && (
          <>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <b>
                {doneCount} / {rows.length} connected
              </b>
              <span className="spacer" />
              <button
                onClick={() =>
                  copy(pending.map((r) => `${r.name}: ${linkFor(r)}`).join("\n"), "all")
                }
                disabled={pending.length === 0}
              >
                {copied === "all" ? "Copied ✓" : `Copy all ${pending.length} links`}
              </button>
              <button onClick={() => onRefresh()}>Check now</button>
            </div>

            <div>
              {rows.map((r, i) => {
                const done = isDone(r);
                const link = linkFor(r);
                return (
                  <div
                    key={i}
                    className="client-item"
                    style={{ gap: 8, color: "var(--text)", borderBottom: "1px solid var(--border)", borderRadius: 0 }}
                  >
                    <span style={{ minWidth: 0, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {done ? "✅" : "⏳"} <b>{r.name}</b>{" "}
                      {r.email && r.email !== r.name && (
                        <span className="muted" style={{ fontSize: 12 }}>{r.email}</span>
                      )}
                    </span>
                    {done ? (
                      <span className="badge">Connected</span>
                    ) : (
                      <span style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                        <button style={{ padding: "4px 8px", fontSize: 12 }} onClick={() => copy(link, `l${i}`)}>
                          {copied === `l${i}` ? "Copied ✓" : "Copy link"}
                        </button>
                        <button style={{ padding: "4px 8px", fontSize: 12 }} onClick={() => copy(messageFor(r), `m${i}`)}>
                          {copied === `m${i}` ? "Copied ✓" : "Copy message"}
                        </button>
                        {r.email && (
                          <a
                            href={`mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent(
                              "Quick one: connect your inbox"
                            )}&body=${encodeURIComponent(messageFor(r))}`}
                          >
                            <button style={{ padding: "4px 8px", fontSize: 12 }}>Email</button>
                          </a>
                        )}
                        <a href={link} target="_blank" rel="noreferrer">
                          <button style={{ padding: "4px 8px", fontSize: 12 }}>Open</button>
                        </a>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              <b>Open</b> is for when the client is with you: they sign in on your screen
              and click Allow. The Google screen always shows an account picker, so you can
              go down the list one after another in the same browser.
            </div>
          </>
        )}

        <div style={{ display: "flex" }}>
          <span className="spacer" />
          <button onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
