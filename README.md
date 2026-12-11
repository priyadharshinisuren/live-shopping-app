# ShopOn – Swipe. Bid. Shop. Own.
Live shopping with swipe-to-bid auctions, Buy Now, rewards and an AI shopping buddy.
Stack: FastAPI + PostgreSQL (backend), React + Vite (frontend), WebSockets for live bids.

## Run
1. `docker compose up -d`            # PostgreSQL
2. Backend:
   cd backend && python -m venv .venv && source .venv/bin/activate
   pip install -r requirements.txt
   cp .env.example .env              # add ANTHROPIC_API_KEY for the AI buddy (optional)
   export $(grep -v '^#' .env | xargs) && uvicorn main:app --reload
3. Frontend: cd frontend && npm install && npm run dev  -> http://localhost:5173
Sign up in the app. Demo data is seeded on first start. API docs: http://localhost:8000/docs

## Notes
- Video is a looping sample clip. For real live streaming plug in LiveKit/Agora/Mux and replace <video> in Room.
- Payments are simulated (orders are recorded). Add Razorpay/UPI in POST /items/{id}/buy.

## v3 – mobile shell
Tabs: Feed (swipe reels) · Shop (search + Buy now / cart) · Sell (start an auction) · Orders · Profile.
Profile has email login, Demo 1-3 quick switch (password `demo123`) and a Backend API endpoint field for phones on your Wi-Fi
(run uvicorn with `--host 0.0.0.0`, then enter http://<your-PC-IP>:8000).
If you ran an earlier version, reset the DB once because tables changed: `docker compose down -v && docker compose up -d`.
