require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Database = require("better-sqlite3");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error("JWT_SECRET must be set to a random value of at least 32 characters.");
  process.exit(1);
}
const dbPath = process.env.DATABASE_FILE || path.join(__dirname, "..", "data", "nova-fx.sqlite");
const fs = require("fs");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL,
 password_hash TEXT NOT NULL, name TEXT NOT NULL, balance REAL NOT NULL DEFAULT 10000,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
 symbol TEXT NOT NULL, side TEXT NOT NULL CHECK(side IN ('BUY','SELL')),
 quantity REAL NOT NULL, price REAL NOT NULL, status TEXT NOT NULL DEFAULT 'OPEN',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, closed_at TEXT
);
CREATE TABLE IF NOT EXISTS leads (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL,
 message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'NEW',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS payment_requests (
 id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
 direction TEXT NOT NULL CHECK(direction IN ('DEPOSIT','WITHDRAWAL')),
 method TEXT NOT NULL CHECK(method IN ('MPESA','BANK')),
 amount REAL NOT NULL CHECK(amount > 0), currency TEXT NOT NULL DEFAULT 'KES',
 status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK(status IN ('PENDING_REVIEW','APPROVED_FOR_SANDBOX','REJECTED')),
 provider_reference TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 reviewed_at TEXT, reviewed_by INTEGER
);
CREATE TABLE IF NOT EXISTS audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL,
 detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);
const cleanEmail = e => String(e||"").trim().toLowerCase();
const audit = db.prepare("INSERT INTO audit(user_id,action,detail) VALUES(?,?,?)");
if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
  if (process.env.ADMIN_PASSWORD.length < 14) throw new Error("ADMIN_PASSWORD must be at least 14 characters.");
  const adminEmail = cleanEmail(process.env.ADMIN_EMAIL);
  const exists = db.prepare("SELECT id FROM users WHERE email=?").get(adminEmail);
  if (!exists) {
    db.prepare("INSERT INTO users(name,email,password_hash,balance) VALUES(?,?,?,0)")
      .run("Nova FX Administrator", adminEmail, bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12));
  }
}
const quotes = { EURUSD:1.0842, GBPUSD:1.2718, USDJPY:157.35, XAUUSD:2628.4, USDKES:129.4 };
const allowedQuoteSymbols = new Set(Object.keys(quotes));
let mt5Quotes = new Map();
let mt5UpdatedAt = 0;
let mt5Server = "";
app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc:["'self'"], scriptSrc:["'self'"], styleSrc:["'self'"], imgSrc:["'self'","data:"], connectSrc:["'self'"], objectSrc:["'none'"], upgradeInsecureRequests: [] }}}));
app.use(express.json({limit:"20kb"}));
app.use(rateLimit({windowMs:15*60*1000,limit:250,standardHeaders:true,legacyHeaders:false}));
app.use(express.static(path.join(__dirname,"..","public"),{ extensions:["html"] }));
function tokenFor(user){ return jwt.sign({sub:user.id,email:user.email},JWT_SECRET,{expiresIn:"12h",issuer:"nova-fx"}); }
function auth(req,res,next){
 const raw=(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
 try { if(!raw) throw new Error(); req.user=jwt.verify(raw,JWT_SECRET,{issuer:"nova-fx"}); next(); }
 catch { res.status(401).json({error:"Please sign in again."}); }
}
function admin(req,res,next){
 if(!process.env.ADMIN_EMAIL || cleanEmail(req.user.email)!==cleanEmail(process.env.ADMIN_EMAIL)) return res.status(403).json({error:"Admin access required."});
 next();
}
function validPassword(p){return typeof p==="string" && p.length>=10 && p.length<=128;}
app.get("/api/health",(req,res)=>res.json({ok:true,service:"nova-fx-demo",liveTrading:false,payments:false}));
app.post("/api/register", (req,res)=>{
 const name=String(req.body.name||"").trim().slice(0,80), email=cleanEmail(req.body.email), password=req.body.password;
 if(name.length<2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !validPassword(password) || (process.env.ADMIN_EMAIL && email===cleanEmail(process.env.ADMIN_EMAIL))) return res.status(400).json({error:"Enter a name, valid email, and password of at least 10 characters."});
 try{
  const info=db.prepare("INSERT INTO users(name,email,password_hash) VALUES(?,?,?)").run(name,email,bcrypt.hashSync(password,12));
  const user=db.prepare("SELECT id,name,email,balance FROM users WHERE id=?").get(info.lastInsertRowid);
  audit.run(user.id,"REGISTER","Demo account created");
  res.status(201).json({token:tokenFor(user),user});
 }catch(e){ if(String(e.code).includes("SQLITE_CONSTRAINT")) return res.status(409).json({error:"An account with this email already exists."}); res.status(500).json({error:"Could not create account."}); }
});
app.post("/api/login",(req,res)=>{
 const email=cleanEmail(req.body.email), password=String(req.body.password||"");
 const user=db.prepare("SELECT * FROM users WHERE email=?").get(email);
 if(!user || !bcrypt.compareSync(password,user.password_hash)) return res.status(401).json({error:"Email or password is incorrect."});
 audit.run(user.id,"LOGIN","Successful sign in");
 res.json({token:tokenFor(user),user:{id:user.id,name:user.name,email:user.email,balance:user.balance}});
});
app.get("/api/me",auth,(req,res)=>{
 const user=db.prepare("SELECT id,name,email,balance,created_at FROM users WHERE id=?").get(req.user.sub);
 if(!user) return res.status(404).json({error:"Account not found."});
 res.json({user});
});
app.post("/api/mt5/quotes",(req,res)=>{
 const expected=process.env.MT5_BRIDGE_KEY, provided=String(req.get("x-nova-bridge-key")||"");
 if(!expected || !provided || Buffer.byteLength(expected)!==Buffer.byteLength(provided) || !crypto.timingSafeEqual(Buffer.from(expected),Buffer.from(provided))) return res.status(401).json({error:"Unauthorized bridge."});
 const incoming=Array.isArray(req.body.quotes)?req.body.quotes:[];
 if(incoming.length<1 || incoming.length>20) return res.status(400).json({error:"Provide between 1 and 20 quotes."});
 const next=new Map();
 for(const q of incoming){
  const symbol=String(q.symbol||"").toUpperCase(), bid=Number(q.bid), ask=Number(q.ask), price=Number(q.price);
  if(!allowedQuoteSymbols.has(symbol) || !Number.isFinite(bid) || !Number.isFinite(ask) || !Number.isFinite(price) || bid<=0 || ask<bid || price<=0) continue;
  next.set(symbol,{symbol,bid,ask,price});
 }
 if(!next.size) return res.status(400).json({error:"No supported valid quotes received."});
 mt5Quotes=next; mt5UpdatedAt=Date.now(); mt5Server=String(req.body.server||"MT5 demo").slice(0,80);
 res.json({ok:true,received:next.size,updatedAt:new Date(mt5UpdatedAt).toISOString()});
});
app.get("/api/quotes",(req,res)=>{
 const ageMs=Date.now()-mt5UpdatedAt;
 if(process.env.MT5_PUBLIC_DISPLAY_ENABLED==="true" && mt5Quotes.size && ageMs<=30000) return res.json({quotes:Array.from(mt5Quotes.values()),live:true,simulated:false,source:"Exness MT5 demo",server:mt5Server,updatedAt:new Date(mt5UpdatedAt).toISOString(),ageSeconds:Math.floor(ageMs/1000)});
 res.json({quotes:Object.entries(quotes).map(([symbol,price],i)=>({symbol,price:price*(1+Math.sin(Date.now()/60000+i)*0.0008)})),live:false,simulated:true,source:"Simulated fallback",updatedAt:null,ageSeconds:null});
});

const paymentMode = "SANDBOX_ONLY";
app.get("/api/payments/mode", (req,res)=>res.json({mode:paymentMode,realMoneyEnabled:false,providerConnected:false,notice:"Test requests only. No money is collected, transferred, or credited."}));
app.post("/api/payments/deposits",auth,(req,res)=>{
 const amount=Number(req.body.amount), method=String(req.body.method||"").toUpperCase();
 if(!Number.isFinite(amount) || amount<100 || amount>1000000 || !["MPESA","BANK"].includes(method)) return res.status(400).json({error:"Enter a KES amount from 100 to 1,000,000 and choose M-Pesa or bank transfer."});
 const id=crypto.randomUUID();
 db.prepare("INSERT INTO payment_requests(id,user_id,direction,method,amount) VALUES(?,?,'DEPOSIT',?,?)").run(id,req.user.sub,method,amount);
 audit.run(req.user.sub,"SANDBOX_DEPOSIT_REQUEST",method+" KES "+amount+"; no payment initiated");
 res.status(201).json({request:{id,direction:"DEPOSIT",method,amount,currency:"KES",status:"PENDING_REVIEW"},notice:"Sandbox request recorded only. Do not send money; no M-Pesa prompt or bank payment has been initiated."});
});
app.post("/api/payments/withdrawals",auth,(req,res)=>{
 const amount=Number(req.body.amount), method=String(req.body.method||"").toUpperCase();
 if(!Number.isFinite(amount) || amount<100 || amount>1000000 || !["MPESA","BANK"].includes(method)) return res.status(400).json({error:"Enter a KES amount from 100 to 1,000,000 and choose M-Pesa or bank transfer."});
 const id=crypto.randomUUID();
 db.prepare("INSERT INTO payment_requests(id,user_id,direction,method,amount) VALUES(?,?,'WITHDRAWAL',?,?)").run(id,req.user.sub,method,amount);
 audit.run(req.user.sub,"SANDBOX_WITHDRAWAL_REQUEST",method+" KES "+amount+"; no payout initiated");
 res.status(201).json({request:{id,direction:"WITHDRAWAL",method,amount,currency:"KES",status:"PENDING_REVIEW"},notice:"Sandbox request recorded only. No funds have been reserved or transferred."});
});
app.get("/api/payments",auth,(req,res)=>res.json({requests:db.prepare("SELECT id,direction,method,amount,currency,status,created_at,reviewed_at FROM payment_requests WHERE user_id=? ORDER BY created_at DESC LIMIT 100").all(req.user.sub),realMoneyEnabled:false}));
app.patch("/api/admin/payments/:id",auth,admin,(req,res)=>{
 const status=String(req.body.status||"").toUpperCase();
 if(!["APPROVED_FOR_SANDBOX","REJECTED"].includes(status)) return res.status(400).json({error:"Status must be APPROVED_FOR_SANDBOX or REJECTED."});
 const item=db.prepare("SELECT id,user_id,direction,amount,method FROM payment_requests WHERE id=?").get(String(req.params.id));
 if(!item) return res.status(404).json({error:"Payment request not found."});
 db.prepare("UPDATE payment_requests SET status=?,reviewed_at=CURRENT_TIMESTAMP,reviewed_by=? WHERE id=?").run(status,req.user.sub,item.id);
 audit.run(req.user.sub,"SANDBOX_PAYMENT_REVIEW",item.direction+" "+item.method+" KES "+item.amount+" -> "+status+"; no funds moved");
 res.json({ok:true,status,realMoneyEnabled:false,notice:"Review status updated for testing only. This action never credits a wallet or transfers funds."});
});

app.get("/api/orders",auth,(req,res)=>res.json({orders:db.prepare("SELECT id,symbol,side,quantity,price,status,created_at,closed_at FROM orders WHERE user_id=? ORDER BY id DESC LIMIT 100").all(req.user.sub)}));
app.post("/api/orders",auth,(req,res)=>{
 const symbol=String(req.body.symbol||"").toUpperCase(), side=String(req.body.side||"").toUpperCase(), quantity=Number(req.body.quantity);
 if(!(symbol in quotes) || !["BUY","SELL"].includes(side) || !Number.isFinite(quantity) || quantity<=0 || quantity>100000) return res.status(400).json({error:"Invalid demo order."});
 const user=db.prepare("SELECT balance FROM users WHERE id=?").get(req.user.sub);
 const price=quotes[symbol]*(1+(Math.random()-.5)*.0005), cost=price*quantity;
 if(cost>user.balance) return res.status(400).json({error:"Insufficient demo funds."});
 const tx=db.transaction(()=>{
  db.prepare("UPDATE users SET balance=balance-? WHERE id=?").run(cost,req.user.sub);
  const info=db.prepare("INSERT INTO orders(user_id,symbol,side,quantity,price) VALUES(?,?,?,?,?)").run(req.user.sub,symbol,side,quantity,price);
  audit.run(req.user.sub,"DEMO_ORDER",side+" "+quantity+" "+symbol);
  return info.lastInsertRowid;
 });
 const id=tx(); res.status(201).json({order:db.prepare("SELECT * FROM orders WHERE id=?").get(id),notice:"Simulated only. No real trade was placed."});
});
app.post("/api/orders/:id/close",auth,(req,res)=>{
 const order=db.prepare("SELECT * FROM orders WHERE id=? AND user_id=? AND status='OPEN'").get(Number(req.params.id),req.user.sub);
 if(!order) return res.status(404).json({error:"Open demo order not found."});
 const tx=db.transaction(()=>{
  db.prepare("UPDATE orders SET status='CLOSED',closed_at=CURRENT_TIMESTAMP WHERE id=?").run(order.id);
  db.prepare("UPDATE users SET balance=balance+? WHERE id=?").run(order.price*order.quantity,req.user.sub);
  audit.run(req.user.sub,"DEMO_CLOSE","Closed order "+order.id);
 }); tx(); res.json({ok:true,notice:"Demo position closed."});
});
app.post("/api/leads",(req,res)=>{
 const name=String(req.body.name||"").trim().slice(0,80),email=cleanEmail(req.body.email),message=String(req.body.message||"").trim().slice(0,1500);
 if(name.length<2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length<10) return res.status(400).json({error:"Please provide your name, valid email and a message of at least 10 characters."});
 db.prepare("INSERT INTO leads(name,email,message) VALUES(?,?,?)").run(name,email,message);
 res.status(201).json({ok:true,message:"Thank you. Your enquiry has been received."});
});
app.get("/api/admin/overview",auth,admin,(req,res)=>{
 res.json({users:db.prepare("SELECT COUNT(*) n FROM users").get().n,leads:db.prepare("SELECT COUNT(*) n FROM leads").get().n,orders:db.prepare("SELECT COUNT(*) n FROM orders").get().n,recentUsers:db.prepare("SELECT id,name,email,balance,created_at FROM users ORDER BY id DESC LIMIT 50").all(),recentLeads:db.prepare("SELECT id,name,email,message,status,created_at FROM leads ORDER BY id DESC LIMIT 30").all(),audit:db.prepare("SELECT action,detail,created_at FROM audit ORDER BY id DESC LIMIT 30").all()});
});
app.patch("/api/admin/leads/:id",auth,admin,(req,res)=>{
 const status=String(req.body.status||"").toUpperCase();
 if(!["NEW","CONTACTED","CLOSED"].includes(status)) return res.status(400).json({error:"Invalid status."});
 const result=db.prepare("UPDATE leads SET status=? WHERE id=?").run(status,Number(req.params.id));
 if(!result.changes) return res.status(404).json({error:"Lead not found."});
 res.json({ok:true});
});
app.use("/api",(req,res)=>res.status(404).json({error:"API endpoint not found."}));
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"..","public","index.html")));
app.listen(PORT,"0.0.0.0",()=>console.log("Nova FX demo listening on "+PORT));
