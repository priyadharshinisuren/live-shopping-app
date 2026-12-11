import { useEffect, useRef, useState } from "react";
import { api, inr, wsUrl, getApi, setApi, DEFAULT_API } from "./api";

function Logo({ size = 34 }) {
  return <img src="/logo.png" alt="ShopOn" height={size} className="logo" />;
}

function useLeft(end) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = () => setN(Math.max(0, Math.floor((new Date(end) - Date.now()) / 1000)));
    t(); const h = setInterval(t, 500); return () => clearInterval(h);
  }, [end]);
  return n;
}
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function LoginForm({ onAuth }) {
  const [mode, setMode] = useState("login");
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setErr("");
    try { const d = await api(`/auth/${mode}`, { method: "POST", body: f }); localStorage.setItem("token", d.token); onAuth(d.user); }
    catch (x) { setErr(x.message); }
  };
  return (
    <form className="card form" onSubmit={submit}>
      <h2>Sign In to SHOPON</h2>
      {mode === "register" && <label>Name<input required value={f.name} onChange={set("name")} autoComplete="name" /></label>}
      <label>Email<input required type="email" value={f.email} onChange={set("email")} autoComplete="email" /></label>
      <label>Password<input required type="password" minLength={6} value={f.password} onChange={set("password")} autoComplete={mode === "login" ? "current-password" : "new-password"} /></label>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn">{mode === "login" ? "Sign In" : "Register & get 100 points"}</button>
      <button type="button" className="link" onClick={() => setMode(mode === "login" ? "register" : "login")}>{mode === "login" ? "New here? Register" : "Have an account? Sign in"}</button>
    </form>
  );
}

function TinderCard({ item, left, live, onBid, onPass }) {
  const [d, setD] = useState(0), [drag, setDrag] = useState(false), start = useRef(null);
  const down = (e) => { start.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); setDrag(true); };
  const move = (e) => { if (start.current !== null) setD(e.clientX - start.current); };
  const up = () => {
    if (start.current === null) return;
    const x = d; start.current = null; setD(0); setDrag(false);
    if (x > 110) onBid(); else if (x < -110) onPass();
  };
  const op = (v) => Math.min(1, Math.max(0, v / 110));
  return (
    <div className="tcard" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      style={{ transform: `translateX(${d}px) rotate(${d / 18}deg)`, transition: drag ? "none" : "transform .25s" }}>
      <span className="stamp bid" style={{ opacity: op(d) }}>BID</span>
      <span className="stamp pass" style={{ opacity: op(-d) }}>PASS</span>
      <img src={item.image} alt="" draggable={false} />
      <div className="tinfo">
        <h3>{item.title}</h3>
        <p className="price">{inr(item.current)}</p>
        <p className="muted">{item.bids} bids{item.leader ? ` · ${item.leader} leads` : ""}</p>
      </div>
      <div className={"timer" + (live && left < 15 ? " hot" : "")}>{live ? clock(left) : item.status === "sold" ? "Sold" : "Ended"}</div>
      <p className="hint">Swipe right to bid {inr(item.next_bid)} · left to pass</p>
    </div>
  );
}

function Reel({ s, next, open, reload, refresh, toast, need }) {
  const cur = s.items.find((i) => i.status === "live") || s.items[s.items.length - 1];
  const left = useLeft(cur.ends_at);
  const live = cur.status === "live" && left > 0;
  const act = async (path, body, msg) => {
    if (!need()) return;
    try { await api(path, { method: "POST", body }); toast(msg); refresh(); reload(); } catch (e) { toast(e.message); }
  };
  const bid = () => live && act(`/items/${cur.id}/bid`, { amount: cur.next_bid }, `Bid placed ${inr(cur.next_bid)} · +5 points`);
  const buy = () => live && act(`/items/${cur.id}/buy`, null, "Order placed · +50 points");
  return (
    <section className="reel">
      <video src={s.video} poster={s.cover} autoPlay muted loop playsInline />
      <div className="shade" />
      <span className="live">LIVE</span>
      <span className="views">{s.viewers} watching</span>
      <div className="rbottom">
        <button className="host" onClick={() => need() && open(s.id)}><b>@{s.host}</b><small>{s.title} · open room, chat & AI buddy</small></button>
        <TinderCard key={cur.id} item={cur} left={left} live={live} onBid={bid} onPass={next} />
        <div className="actions">
          <button className="round pass" onClick={next} aria-label="Pass, go to next stream">✕</button>
          <button className="round buy" onClick={buy} disabled={!live}>Buy {inr(cur.buy_now)}</button>
          <button className="round go" onClick={bid} disabled={!live} aria-label={`Bid ${inr(cur.next_bid)}`}>Bid</button>
        </div>
      </div>
    </section>
  );
}

function Feed({ open, refresh, toast, need, q }) {
  const [streams, setStreams] = useState([]), box = useRef();
  const load = async () => {
    const l = await api("/streams");
    setStreams(await Promise.all(l.map((x) => api(`/streams/${x.id}`).then((d) => ({ ...x, ...d })))));
  };
  useEffect(() => { load(); const h = setInterval(load, 4000); return () => clearInterval(h); }, []);
  const next = () => box.current.scrollBy({ top: box.current.clientHeight, behavior: "smooth" });
  return (
    <div className="reels" ref={box}>
      {streams.filter((s) => !q || `${s.title} ${s.host}`.toLowerCase().includes(q.toLowerCase())).map((s) => <Reel key={s.id} s={s} next={next} open={open} reload={load} refresh={refresh} toast={toast} need={need} />)}
    </div>
  );
}

function SwipeBid({ label, onDone, disabled }) {
  const track = useRef(), drag = useRef(false);
  const [x, setX] = useState(0);
  const max = () => track.current.offsetWidth - 56;
  const move = (e) => {
    if (!drag.current) return;
    const r = track.current.getBoundingClientRect();
    setX(Math.max(0, Math.min(max(), e.clientX - r.left - 28)));
  };
  const up = () => {
    if (!drag.current) return;
    drag.current = false;
    if (x > max() * 0.85) onDone();
    setX(0);
  };
  return (
    <div className={"swipe" + (disabled ? " off" : "")} ref={track} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <span>{label}</span>
      <div className="knob" style={{ transform: `translateX(${x}px)` }}
        onPointerDown={(e) => { if (disabled) return; drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); }}>›››</div>
      <button className="sr" onClick={onDone} disabled={disabled}>{label}</button>
    </div>
  );
}

function Room({ id, refresh, toast }) {
  const [s, setS] = useState(null), [chat, setChat] = useState([]), [tab, setTab] = useState("chat");
  const [txt, setTxt] = useState(""), [ai, setAi] = useState([{ r: "bot", t: "Hi! Ask me what to bid, how much to spend, or whether Buy Now is worth it." }]);
  const ws = useRef();
  useEffect(() => {
    const load = () => api(`/streams/${id}`).then(setS);
    load(); const poll = setInterval(load, 5000);
    const w = new WebSocket(`${wsUrl()}/ws/${id}?token=${localStorage.getItem("token")}`); ws.current = w;
    w.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === "item") setS((p) => p && { ...p, items: p.items.map((i) => (i.id === m.id ? m : i)) });
      else setChat((c) => [...c.slice(-60), m]);
    };
    return () => { clearInterval(poll); w.close(); };
  }, [id]);
  const cur = s && (s.items.find((i) => i.status === "live") || s.items[s.items.length - 1]);
  const left = useLeft(cur?.ends_at);
  if (!s) return <p className="muted">Loading stream…</p>;
  const act = async (path, body, msg) => {
    try { await api(path, { method: "POST", body }); refresh(); toast(msg); } catch (e) { toast(e.message); }
  };
  const live = cur.status === "live" && left > 0;
  const send = async (e) => {
    e.preventDefault(); if (!txt.trim()) return;
    const t = txt; setTxt("");
    if (tab === "chat") return ws.current.send(t);
    setAi((a) => [...a, { r: "me", t }]);
    try { const d = await api("/ai/assist", { method: "POST", body: { message: t, stream_id: id } }); setAi((a) => [...a, { r: "bot", t: d.reply }]); }
    catch (x) { setAi((a) => [...a, { r: "bot", t: x.message }]); }
  };
  return (
    <div className="room">
      <div className="video">
        <video src={s.video} autoPlay muted loop playsInline />
        <span className="live">LIVE</span>
        <span className="vtitle"><b>{s.title}</b><small>@{s.host}</small></span>
      </div>
      <aside className="panel">
        <div className="card item">
          <img src={cur.image} alt={cur.title} />
          <div className="info">
            <h3>{cur.title}</h3>
            <p className="price">{inr(cur.current)}</p>
            <p className="muted">{cur.bids} bids{cur.leader ? ` · ${cur.leader} leads` : ""}</p>
          </div>
          <div className={"timer" + (live && left < 15 ? " hot" : "")}>{live ? clock(left) : cur.status === "sold" ? "Sold" : "Ended"}</div>
        </div>
        <SwipeBid disabled={!live} label={`Swipe to bid ${inr(cur.next_bid)}`} onDone={() => act(`/items/${cur.id}/bid`, { amount: cur.next_bid }, "Bid placed · +5 points")} />
        <button className="btn ghost" disabled={!live} onClick={() => act(`/items/${cur.id}/buy`, null, "Order placed · +50 points")}>Buy now {inr(cur.buy_now)}</button>
        <div className="lineup">{s.items.map((i) => <span key={i.id} className={i.id === cur.id ? "on" : ""}>{i.title} · {i.status}</span>)}</div>
        <div className="tabs" role="tablist">
          <button className={tab === "chat" ? "on" : ""} onClick={() => setTab("chat")}>Live chat</button>
          <button className={tab === "ai" ? "on" : ""} onClick={() => setTab("ai")}>AI buddy</button>
        </div>
        <div className="msgs" aria-live="polite">
          {tab === "chat" ? chat.map((m, i) => <p key={i}><b>{m.name}</b> {m.text}</p>)
            : ai.map((m, i) => <p key={i} className={m.r}>{m.t}</p>)}
        </div>
        <form className="send" onSubmit={send}>
          <input value={txt} onChange={(e) => setTxt(e.target.value)} placeholder={tab === "chat" ? "Say something to the room" : "Ask the AI buddy"} />
          <button className="btn">Send</button>
        </form>
      </aside>
    </div>
  );
}

function Rewards({ refresh, toast }) {
  const [r, setR] = useState(null);
  const load = () => api("/rewards").then(setR);
  useEffect(() => { load(); }, []);
  if (!r) return null;
  const claim = async (k) => { try { await api(`/rewards/claim/${k}`, { method: "POST" }); toast("Reward added"); load(); refresh(); } catch (e) { toast(e.message); } };
  return (
    <section>
      <h2 className="h">Rewards & challenges</h2>
      <div className="card big"><span>Your points</span><b>{r.points}</b></div>
      {r.challenges.map((c) => (
        <div key={c.key} className="card chal">
          <div><b>{c.title}</b><p className="muted">+{c.reward} points</p>
            <div className="bar"><i style={{ width: `${(c.progress / c.target) * 100}%` }} /></div></div>
          <button className="btn" disabled={c.claimed || c.progress < c.target} onClick={() => claim(c.key)}>
            {c.claimed ? "Claimed" : c.progress < c.target ? `${c.progress}/${c.target}` : "Claim"}
          </button>
        </div>
      ))}
    </section>
  );
}

const Ic = ({ d }) => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const P = { feed: "M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z", shop: "M12 21a9 9 0 100-18 9 9 0 000 18zM15 9l-2 5-4 1 2-5z",
  plus: "M12 5v14M5 12h14", orders: "M6 8h12l-1 12H7zM9 8a3 3 0 016 0", user: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0",
  bell: "M6 16v-5a6 6 0 0112 0v5l2 2H4zM10 21h4", cart: "M3 4h3l2 12h10l2-8H7M10 20h.01M17 20h.01" };

function Shop({ q, open, add, need }) {
  const [items, setItems] = useState([]);
  useEffect(() => { const h = setTimeout(() => api(`/items?q=${encodeURIComponent(q)}`).then(setItems), 250); return () => clearTimeout(h); }, [q]);
  return (
    <div className="page"><h2 className="h">Shop</h2>
      {!items.length && <p className="muted">No products found.</p>}
      <div className="pgrid">{items.map((i) => (
        <div className="card prod" key={i.id}>
          <img src={i.image} alt={i.title} />
          <b>{i.title}</b>
          <span className="price sm">{i.status === "live" ? inr(i.current) : i.status === "sold" ? "Sold" : "Ended"}</span>
          <small className="muted">Buy now {inr(i.buy_now)}</small>
          <div className="row">
            <button className="btn sm" onClick={() => need() && open(i.stream_id)}>Watch</button>
            <button className="btn sm ghost" disabled={i.status !== "live"} onClick={() => add(i.id)}>Add to cart</button>
          </div>
        </div>))}
      </div>
    </div>
  );
}

function Sell({ toast }) {
  const [f, setF] = useState({ title: "", image: "", start_price: "", increment: "50", buy_now: "", minutes: "30" });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    try {
      await api("/items", { method: "POST", body: { ...f, start_price: +f.start_price, increment: +f.increment, buy_now: +f.buy_now, minutes: +f.minutes } });
      toast("Listed! It's now in your live shop on the Feed."); setF({ ...f, title: "", image: "", start_price: "", buy_now: "" });
    } catch (x) { toast(x.message); }
  };
  return (
    <div className="page"><h2 className="h">Sell on SHOPON</h2>
      <form className="card form" onSubmit={submit}>
        <label>Item name<input required value={f.title} onChange={set("title")} /></label>
        <label>Photo link (optional)<input type="url" value={f.image} onChange={set("image")} placeholder="https://…" /></label>
        <label>Starting bid (₹)<input required type="number" min="1" value={f.start_price} onChange={set("start_price")} /></label>
        <label>Bid step (₹)<input required type="number" min="1" value={f.increment} onChange={set("increment")} /></label>
        <label>Buy now price (₹)<input required type="number" min="1" value={f.buy_now} onChange={set("buy_now")} /></label>
        <label>Auction length (minutes)<input required type="number" min="1" max="1440" value={f.minutes} onChange={set("minutes")} /></label>
        <button className="btn">Start auction</button>
      </form>
    </div>
  );
}

function Orders() {
  const [rows, setRows] = useState(null);
  useEffect(() => { api("/orders").then(setRows); }, []);
  return (
    <div className="page"><h2 className="h">Your orders</h2>
      {rows && !rows.length && <p className="muted">No orders yet. Win an auction or tap Buy now.</p>}
      {rows?.map((o) => (
        <div key={o.id} className="card row2"><img src={o.image} alt="" /><div><b>{o.title}</b><p className="muted">{o.kind === "auction" ? "Won auction" : "Bought now"} · {new Date(o.created).toLocaleDateString("en-IN")}</p></div><span className="price sm">{inr(o.amount)}</span></div>
      ))}
    </div>
  );
}

function Profile({ user, setUser, refresh, toast }) {
  const [url, setUrl] = useState("");
  const demo = async (n) => {
    try { const d = await api("/auth/login", { method: "POST", body: { email: `demo${n}@shopon.in`, password: "demo123" } }); localStorage.setItem("token", d.token); setUser(d.user); }
    catch (e) { toast(e.message); }
  };
  return (
    <div className="page">
      {user ? (
        <div className="card"><h2 className="h">{user.name}</h2><p className="muted">{user.email} · ★ {user.points} points</p>
          <button className="btn ghost" onClick={() => { localStorage.removeItem("token"); setUser(null); }}>Log out</button></div>
      ) : <LoginForm onAuth={setUser} />}
      <div className="card form"><h3>Quick Switch Demo Accounts</h3>
        <div className="row">{[1, 2, 3].map((n) => <button key={n} className="btn sm ghost" onClick={() => demo(n)}>Demo {n}</button>)}</div>
      </div>
      <div className="card form"><h3>Backend API Endpoint</h3>
        <p className="muted">Current: {getApi()}</p>
        <div className="row"><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://192.168.1.7:8000" aria-label="API URL" />
          <button className="btn sm" onClick={() => { setApi(url); location.reload(); }}>Apply</button></div>
        <button className="link" onClick={() => { setApi(""); location.reload(); }}>Reset Default ({DEFAULT_API})</button>
      </div>
      {user && <Rewards refresh={refresh} toast={toast} />}
    </div>
  );
}

function Sheet({ kind, close, toast, refresh, countCart }) {
  const [rows, setRows] = useState(null);
  const load = () => api(kind === "cart" ? "/cart" : "/notifications").then(setRows).catch((e) => toast(e.message));
  useEffect(() => { load(); }, [kind]);
  const remove = async (id) => { await api(`/cart/${id}`, { method: "DELETE" }); load(); countCart(); };
  const checkout = async () => { try { const d = await api("/cart/checkout", { method: "POST" }); toast(`Bought ${d.bought} item(s)`); refresh(); countCart(); close(); } catch (e) { toast(e.message); } };
  const total = kind === "cart" && rows ? rows.reduce((a, i) => a + i.buy_now, 0) : 0;
  return (
    <div className="sheet-bg" onClick={close}><div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={kind}>
      <div className="row between"><h2 className="h">{kind === "cart" ? "Your cart" : "Notifications"}</h2><button className="link" onClick={close}>Close</button></div>
      {rows && !rows.length && <p className="muted">Nothing here yet.</p>}
      {kind === "cart" ? rows?.map((i) => (
        <div key={i.id} className="card row2"><img src={i.image} alt="" /><div><b>{i.title}</b><p className="muted">{inr(i.buy_now)}</p></div><button className="link" onClick={() => remove(i.id)}>Remove</button></div>
      )) : rows?.map((n) => <div key={n.id} className="card"><p style={{ margin: 0 }}>{n.text}</p></div>)}
      {kind === "cart" && rows?.length > 0 && <button className="btn" onClick={checkout}>Checkout · {inr(total)}</button>}
    </div></div>
  );
}

export default function App() {
  const [user, setUser] = useState(null), [ready, setReady] = useState(false), [tab, setTab] = useState("feed");
  const [room, setRoom] = useState(null), [q, setQ] = useState(""), [msg, setMsg] = useState(""), [sheet, setSheet] = useState(null), [cartN, setCartN] = useState(0);
  const toast = (t) => { setMsg(t); setTimeout(() => setMsg(""), 2600); };
  const refresh = () => api("/me").then(setUser).catch(() => {});
  const countCart = () => api("/cart").then((c) => setCartN(c.length)).catch(() => {});
  useEffect(() => { (localStorage.getItem("token") ? api("/me").then(setUser).catch(() => localStorage.removeItem("token")) : Promise.resolve()).finally(() => setReady(true)); }, []);
  useEffect(() => { user ? countCart() : setCartN(0); }, [user]);
  const need = () => { if (user) return true; toast("Sign in to continue"); setTab("profile"); setRoom(null); setSheet(null); return false; };
  const go = (t) => { if ((t === "sell" || t === "orders") && !need()) return; setTab(t); setRoom(null); };
  const add = async (id) => { if (!need()) return; try { await api(`/cart/${id}`, { method: "POST" }); toast("Added to cart"); countCart(); } catch (e) { toast(e.message); } };
  if (!ready) return null;
  const tabs = [["feed", "Feed", P.feed], ["shop", "Shop", P.shop], ["sell", "Sell", P.plus], ["orders", "Orders", P.orders], ["profile", "Profile", P.user]];
  return (
    <div className="app">
      <header className="top">
        <Logo size={30} /><span className="sp" />
        <button className="ic" aria-label="Notifications" onClick={() => need() && setSheet("notes")}><Ic d={P.bell} /></button>
        <button className="ic" aria-label="Cart" onClick={() => need() && setSheet("cart")}><Ic d={P.cart} />{cartN > 0 && <i>{cartN}</i>}</button>
        {user ? <button className="pts" onClick={() => go("profile")}>★ {user.points}</button> : <button className="btn sm" onClick={() => go("profile")}>Sign in</button>}
      </header>
      <div className="search"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search SHOPON products, live shows, sellers…" aria-label="Search" /></div>
      <main className="body">
        {room ? <div className="page"><button className="link" onClick={() => setRoom(null)}>← Back</button><Room id={room} refresh={refresh} toast={toast} /></div>
          : tab === "feed" ? <Feed open={setRoom} refresh={refresh} toast={toast} need={need} q={q} />
          : tab === "shop" ? <Shop q={q} open={setRoom} add={add} need={need} />
          : tab === "sell" ? <Sell toast={toast} />
          : tab === "orders" ? <Orders />
          : <Profile user={user} setUser={setUser} refresh={refresh} toast={toast} />}
      </main>
      <nav className="tabs-bar">
        {tabs.map(([k, l, d]) => (
          <button key={k} className={(tab === k && !room ? "on " : "") + (k === "sell" ? "plusb" : "")} onClick={() => go(k)}>
            {k === "sell" ? <span className="plus"><Ic d={d} /></span> : <Ic d={d} />}<small>{l}</small>
          </button>))}
      </nav>
      {sheet && <Sheet kind={sheet === "cart" ? "cart" : "notes"} close={() => setSheet(null)} toast={toast} refresh={refresh} countCart={countCart} />}
      {msg && <div className="toast" role="status">{msg}</div>}
    </div>
  );
}
