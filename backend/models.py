import os
from datetime import datetime
from sqlalchemy import create_engine, Column, Integer, String, DateTime, ForeignKey
from sqlalchemy.orm import declarative_base, sessionmaker

engine = create_engine(os.getenv("DATABASE_URL", "postgresql+psycopg2://shopon:shopon@localhost:5432/shopon"))
SessionLocal = sessionmaker(bind=engine, autoflush=False)
Base = declarative_base()

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    email = Column(String, unique=True, index=True, nullable=False)
    name = Column(String, nullable=False)
    password = Column(String, nullable=False)
    points = Column(Integer, default=0)

class Stream(Base):
    __tablename__ = "streams"
    id = Column(Integer, primary_key=True)
    title = Column(String)
    host = Column(String)
    video = Column(String)
    cover = Column(String)
    viewers = Column(Integer, default=0)
    owner_id = Column(Integer, nullable=True)

class Item(Base):
    __tablename__ = "items"
    id = Column(Integer, primary_key=True)
    stream_id = Column(Integer, ForeignKey("streams.id"), index=True)
    title = Column(String)
    image = Column(String)
    start_price = Column(Integer)
    increment = Column(Integer)
    buy_now = Column(Integer)
    current_bid = Column(Integer, default=0)
    bid_count = Column(Integer, default=0)
    leader_id = Column(Integer, nullable=True)
    leader_name = Column(String, nullable=True)
    ends_at = Column(DateTime)
    status = Column(String, default="live")  # live | sold | ended

class Bid(Base):
    __tablename__ = "bids"
    id = Column(Integer, primary_key=True)
    item_id = Column(Integer, ForeignKey("items.id"))
    user_id = Column(Integer, ForeignKey("users.id"), index=True)
    amount = Column(Integer)
    created = Column(DateTime, default=datetime.utcnow)

class Order(Base):
    __tablename__ = "orders"
    id = Column(Integer, primary_key=True)
    item_id = Column(Integer, ForeignKey("items.id"))
    user_id = Column(Integer, ForeignKey("users.id"), index=True)
    amount = Column(Integer)
    kind = Column(String)  # auction | buy_now
    created = Column(DateTime, default=datetime.utcnow)

class Claim(Base):
    __tablename__ = "claims"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True)
    key = Column(String)

class Cart(Base):
    __tablename__ = "cart"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True)
    item_id = Column(Integer, ForeignKey("items.id"))

class Notification(Base):
    __tablename__ = "notifications"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True)
    text = Column(String)
    created = Column(DateTime, default=datetime.utcnow)
