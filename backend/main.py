import os, hashlib, secrets, jwt
from datetime import datetime, timedelta
from fastapi import FastAPI, Depends, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, EmailStr
from sqlalchemy.orm import Session
from models import *

SECRET = os.getenv("JWT_SECRET", "change-me")
app = FastAPI(title="ShopOn API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
bearer = HTTPBearer()

def db():
    s = SessionLocal()
    try:
        yield s
    finally:
        s.close()

# ---------- auth ----------
def hash_pw(pw, salt=None):
    salt = salt or secrets.token_hex(8)
    return salt + "$" + hashlib.pbkdf2_hmac("sha256", pw.encode(), salt.encode(), 100_000).hex()

def make_token(uid):
    return jwt.encode({"sub": str(uid), "exp": datetime.utcnow() + timedelta(days=7)}, SECRET, "HS256")

def user_from_token(tok, s):
    try:
        uid = int(jwt.decode(tok, SECRET, ["HS256"])["sub"])
    except Exception:
        raise HTTPException(401, "Please log in again")
    u = s.get(User, uid)
    if not u:
        raise HTTPException(401, "Account not found")
    return u

def current_user(c: HTTPAuthorizationCredentials = Depends(bearer), s: Session = Depends(db)):
    return user_from_token(c.credentials, s)

class RegisterIn(BaseModel):
    name: str
    email: EmailStr
    password: str

class LoginIn(BaseModel):
    email: EmailStr
    password: str

def user_out(u):
    return {"id": u.id, "name": u.name, "email": u.email, "points": u.points}

@app.post("/auth/register")
def register(b: RegisterIn, s: Session = Depends(db)):
    if len(b.password) < 6:
        raise HTTPException(400, "Password must be at least 6 characters")
    if s.query(User).filter(User.email == b.email.lower()).first():
        raise HTTPException(400, "This email is already registered")
    u = User(name=b.name.strip(), email=b.email.lower(), password=hash_pw(b.password), points=100)  # welcome bonus
    s.add(u); s.commit()
    return {"token": make_token(u.id), "user": user_out(u)}

@app.post("/auth/login")
def login(b: LoginIn, s: Session = Depends(db)):
    u = s.query(User).filter(User.email == b.email.lower()).first()
    if not u or not secrets.compare_digest(hash_pw(b.password, u.password.split("$")[0]), u.password):
        raise HTTPException(401, "Wrong email or password")
    return {"token": make_token(u.id), "user": user_out(u)}

@app.get("/me")
def me(u: User = Depends(current_user)):
    return user_out(u)

# ---------- live rooms ----------
class Hub:
    def __init__(self):
        self.rooms = {}
    async def join(self, sid, ws):
        await ws.accept(); self.rooms.setdefault(sid, []).append(ws)
    def leave(self, sid, ws):
        if ws in self.rooms.get(sid, []):
            self.rooms[sid].remove(ws)
    async def broadcast(self, sid, msg):
        for ws in list(self.rooms.get(sid, [])):
            try:
                await ws.send_json(msg)
            except Exception:
                self.leave(sid, ws)
hub = Hub()

def item_out(i):
    cur = i.current_bid or i.start_price
    return {"id": i.id, "type": "item", "stream_id": i.stream_id, "title": i.title, "image": i.image,
            "current": cur, "next_bid": (i.current_bid + i.increment) if i.current_bid else i.start_price,
            "increment": i.increment, "buy_now": i.buy_now, "bids": i.bid_count, "leader": i.leader_name,
            "ends_at": i.ends_at.isoformat() + "Z", "status": i.status}

def settle(s, i):
    """Close an auction lazily once its timer has passed."""
    if i.status == "live" and i.ends_at < datetime.utcnow():
        if i.leader_id:
            i.status = "sold"
            s.add(Order(item_id=i.id, user_id=i.leader_id, amount=i.current_bid, kind="auction"))
            w = s.get(User, i.leader_id); w.points += 50
            s.add(Notification(user_id=w.id, text=f"You won {i.title} for ₹{i.current_bid}!"))
        else:
            i.status = "ended"
        s.commit()

@app.get("/streams")
def streams(s: Session = Depends(db)):
    return [{"id": x.id, "title": x.title, "host": x.host, "cover": x.cover, "viewers": x.viewers + len(hub.rooms.get(x.id, []))}
            for x in s.query(Stream).all()]

@app.get("/streams/{sid}")
def stream(sid: int, s: Session = Depends(db)):
    x = s.get(Stream, sid)
    if not x:
        raise HTTPException(404, "Stream not found")
    items = s.query(Item).filter(Item.stream_id == sid).order_by(Item.id).all()
    for i in items:
        settle(s, i)
    return {"id": x.id, "title": x.title, "host": x.host, "video": x.video, "items": [item_out(i) for i in items]}

class BidIn(BaseModel):
    amount: int

@app.post("/items/{iid}/bid")
async def bid(iid: int, b: BidIn, u: User = Depends(current_user), s: Session = Depends(db)):
    i = s.query(Item).filter(Item.id == iid).with_for_update().first()
    if not i:
        raise HTTPException(404, "Item not found")
    settle(s, i)
    if i.status != "live":
        raise HTTPException(400, "This auction has ended")
    minimum = (i.current_bid + i.increment) if i.current_bid else i.start_price
    if b.amount < minimum:
        raise HTTPException(400, f"Minimum bid is ₹{minimum}")
    if b.amount >= i.buy_now:
        raise HTTPException(400, "Bid is at Buy Now price – use Buy Now instead")
    if i.leader_id and i.leader_id != u.id:
        s.add(Notification(user_id=i.leader_id, text=f"You were outbid on {i.title}. Now ₹{b.amount}"))
    i.current_bid, i.bid_count, i.leader_id, i.leader_name = b.amount, i.bid_count + 1, u.id, u.name
    if (i.ends_at - datetime.utcnow()).total_seconds() < 10:  # anti-sniping
        i.ends_at += timedelta(seconds=10)
    s.add(Bid(item_id=i.id, user_id=u.id, amount=b.amount)); u.points += 5
    s.commit()
    out = item_out(i)
    await hub.broadcast(i.stream_id, out)
    await hub.broadcast(i.stream_id, {"type": "chat", "name": "ShopOn", "text": f"{u.name} bid ₹{b.amount} on {i.title}"})
    return out

@app.post("/items/{iid}/buy")
async def buy(iid: int, u: User = Depends(current_user), s: Session = Depends(db)):
    i = s.query(Item).filter(Item.id == iid).with_for_update().first()
    if not i:
        raise HTTPException(404, "Item not found")
    settle(s, i)
    if i.status != "live":
        raise HTTPException(400, "Already sold")
    i.status, i.leader_id, i.leader_name, i.current_bid = "sold", u.id, u.name, i.buy_now
    s.add(Order(item_id=i.id, user_id=u.id, amount=i.buy_now, kind="buy_now")); u.points += 50
    s.commit()
    await hub.broadcast(i.stream_id, item_out(i))
    await hub.broadcast(i.stream_id, {"type": "chat", "name": "ShopOn", "text": f"{u.name} bought {i.title}!"})
    return item_out(i)

@app.websocket("/ws/{sid}")
async def ws_room(ws: WebSocket, sid: int, token: str = ""):
    s = SessionLocal()
    try:
        name = user_from_token(token, s).name
    except HTTPException:
        await ws.close(code=4401); s.close(); return
    s.close()
    await hub.join(sid, ws)
    try:
        while True:
            text = (await ws.receive_text()).strip()[:200]
            if text:
                await hub.broadcast(sid, {"type": "chat", "name": name, "text": text})
    except WebSocketDisconnect:
        hub.leave(sid, ws)

# ---------- rewards ----------
CHALLENGES = [("bids3", "Place 3 bids", 3, 50, "bids"), ("buy1", "Buy your first item", 1, 100, "orders"),
              ("bids10", "Place 10 bids", 10, 200, "bids")]

def progress(s, u):
    return {"bids": s.query(Bid).filter(Bid.user_id == u.id).count(), "orders": s.query(Order).filter(Order.user_id == u.id).count()}

@app.get("/rewards")
def rewards(u: User = Depends(current_user), s: Session = Depends(db)):
    p = progress(s, u)
    done = {c.key for c in s.query(Claim).filter(Claim.user_id == u.id)}
    return {"points": u.points, "challenges": [{"key": k, "title": t, "target": n, "reward": r, "progress": min(p[m], n), "claimed": k in done}
                                              for k, t, n, r, m in CHALLENGES]}

@app.post("/rewards/claim/{key}")
def claim(key: str, u: User = Depends(current_user), s: Session = Depends(db)):
    ch = next((c for c in CHALLENGES if c[0] == key), None)
    if not ch or progress(s, u)[ch[4]] < ch[2]:
        raise HTTPException(400, "Challenge not complete yet")
    if s.query(Claim).filter(Claim.user_id == u.id, Claim.key == key).first():
        raise HTTPException(400, "Already claimed")
    s.add(Claim(user_id=u.id, key=key)); u.points += ch[3]; s.commit()
    return {"points": u.points}

# ---------- AI shopping buddy ----------
class AIIn(BaseModel):
    message: str
    stream_id: int | None = None

@app.post("/ai/assist")
def assist(b: AIIn, u: User = Depends(current_user), s: Session = Depends(db)):
    q = s.query(Item).filter(Item.status == "live")
    if b.stream_id:
        q = q.filter(Item.stream_id == b.stream_id)
    items = q.limit(15).all()
    catalog = "\n".join(f"- {i.title}: current bid ₹{i.current_bid or i.start_price}, next bid ₹{item_out(i)['next_bid']}, buy now ₹{i.buy_now}, {i.bid_count} bids" for i in items)
    if not os.getenv("ANTHROPIC_API_KEY"):
        return {"reply": "AI buddy is in demo mode (no API key set). Live items right now:\n" + catalog}
    import anthropic
    r = anthropic.Anthropic().messages.create(
        model=os.getenv("ANTHROPIC_MODEL", "claude-sonnet-5-5"), max_tokens=400,
        system="You are ShopOn's friendly live-shopping buddy for Indian shoppers. Prices are in INR (₹). Help users decide what to bid on, "
               "suggest a smart max bid, and compare bidding vs Buy Now. Be brief (under 80 words). Only discuss these live items:\n" + catalog,
        messages=[{"role": "user", "content": b.message}])
    return {"reply": r.content[0].text}

# ---------- shop, sell, cart, orders, notifications ----------
SAMPLE = "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"

@app.get("/items")
def items(q: str = "", s: Session = Depends(db)):
    qs = s.query(Item)
    if q:
        qs = qs.filter(Item.title.ilike(f"%{q}%"))
    rows = qs.order_by(Item.id.desc()).limit(60).all()
    for i in rows:
        settle(s, i)
    return [item_out(i) for i in rows]

class ItemIn(BaseModel):
    title: str
    image: str = ""
    start_price: int
    increment: int = 50
    buy_now: int
    minutes: int = 30

@app.post("/items")
def create_item(b: ItemIn, u: User = Depends(current_user), s: Session = Depends(db)):
    if b.start_price <= 0 or b.buy_now <= b.start_price:
        raise HTTPException(400, "Buy now price must be higher than the start price")
    st = s.query(Stream).filter(Stream.owner_id == u.id).first()
    if not st:
        st = Stream(title=f"{u.name}'s live shop", host=u.name.replace(" ", ""), video=SAMPLE, owner_id=u.id, viewers=0,
                    cover=b.image or f"https://picsum.photos/seed/seller{u.id}/600/800")
        s.add(st); s.flush()
    i = Item(stream_id=st.id, title=b.title.strip(), start_price=b.start_price, increment=max(1, b.increment), buy_now=b.buy_now,
             image=b.image or f"https://picsum.photos/seed/{b.title.replace(' ', '')}/300/300",
             ends_at=datetime.utcnow() + timedelta(minutes=max(1, min(b.minutes, 1440))))
    s.add(i); s.commit()
    return item_out(i)

@app.get("/cart")
def cart(u: User = Depends(current_user), s: Session = Depends(db)):
    return [item_out(s.get(Item, r.item_id)) for r in s.query(Cart).filter(Cart.user_id == u.id)]

@app.post("/cart/checkout")
async def checkout(u: User = Depends(current_user), s: Session = Depends(db)):
    n = 0
    for r in s.query(Cart).filter(Cart.user_id == u.id).all():
        try:
            await buy(r.item_id, u, s); n += 1
        except HTTPException:
            pass
        s.delete(r)
    s.commit()
    return {"bought": n}

@app.post("/cart/{iid}")
def cart_add(iid: int, u: User = Depends(current_user), s: Session = Depends(db)):
    i = s.get(Item, iid)
    if not i or i.status != "live":
        raise HTTPException(400, "This item is no longer available")
    if not s.query(Cart).filter(Cart.user_id == u.id, Cart.item_id == iid).first():
        s.add(Cart(user_id=u.id, item_id=iid)); s.commit()
    return {"ok": True}

@app.delete("/cart/{iid}")
def cart_remove(iid: int, u: User = Depends(current_user), s: Session = Depends(db)):
    s.query(Cart).filter(Cart.user_id == u.id, Cart.item_id == iid).delete(); s.commit()
    return {"ok": True}

@app.get("/orders")
def orders(u: User = Depends(current_user), s: Session = Depends(db)):
    out = []
    for o in s.query(Order).filter(Order.user_id == u.id).order_by(Order.id.desc()):
        it = s.get(Item, o.item_id)
        out.append({"id": o.id, "title": it.title, "image": it.image, "amount": o.amount, "kind": o.kind, "created": o.created.isoformat() + "Z"})
    return out

@app.get("/notifications")
def notifications(u: User = Depends(current_user), s: Session = Depends(db)):
    return [{"id": n.id, "text": n.text, "created": n.created.isoformat() + "Z"}
            for n in s.query(Notification).filter(Notification.user_id == u.id).order_by(Notification.id.desc()).limit(30)]

# ---------- seed ----------
@app.on_event("startup")
def startup():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    if not s.query(Stream).count():
        vid = "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"
        data = [("Sneaker drop: rare kicks", "SoleSista", [("Pink runner sneakers", 1500, 100, 4999), ("Retro high-tops", 2000, 150, 6499)]),
                ("Festive fashion haul", "StyleByAnu", [("Silk dupatta set", 800, 50, 2499), ("Handloom saree", 1800, 100, 5999)]),
                ("Gadget gully", "TechTamizha", [("Wireless headphones", 1200, 100, 3999), ("Smart watch", 1800, 150, 5499)])]
        for n, (t, h, its) in enumerate(data, 1):
            st = Stream(title=t, host=h, video=vid, cover=f"https://picsum.photos/seed/shopon{n}/600/800", viewers=120 * n)
            s.add(st); s.flush()
            for k, (it, p, inc, bn) in enumerate(its):
                s.add(Item(stream_id=st.id, title=it, image=f"https://picsum.photos/seed/{it.replace(' ', '')}/300/300", start_price=p,
                           increment=inc, buy_now=bn, ends_at=datetime.utcnow() + timedelta(minutes=45 + 30 * k)))
        s.commit()
    for n, name in enumerate(["Demo Priya", "Demo Arjun", "Demo Meena"], 1):
        if not s.query(User).filter(User.email == f"demo{n}@shopon.in").first():
            s.add(User(name=name, email=f"demo{n}@shopon.in", password=hash_pw("demo123"), points=250))
    s.commit()
    s.close()
