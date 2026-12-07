require("dotenv").config();

const express = require("express");
const app = express();

const mongoose = require("mongoose");
const path = require("path");
const methodOverride = require("method-override");
const ejsMate = require("ejs-mate");
const session = require("express-session");
const flash = require("connect-flash");
const passport = require("passport");
const LocalStrategy = require("passport-local");

const ExpressError = require("./utils/ExpressError.js");
const User = require("./models/user.js");

// Routers
const listingsRouter = require("./routes/listings.js");
const reviewsRouter = require("./routes/reviews.js");
const userRoutes = require("./routes/user.js");
const paymentRoutes = require("./routes/payment.js");
const walletRoutes = require("./routes/wallet.js");
const bidRoutes = require("./routes/bid.js");
const aiRoutes = require("./routes/ai.js");

// MongoDB Connection
const MONGO_URL = "mongodb://127.0.0.1:27017/finalproject";

async function main() {
  await mongoose.connect(MONGO_URL);
}
main()
  .then(() => console.log("✅ Connected to MongoDB"))
  .catch((err) => console.error("❌ MongoDB Error:", err));

// View Engine
app.engine("ejs", ejsMate);
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// Middleware
app.use(express.static(path.join(__dirname, "public")));
app.use(express.urlencoded({ extended: true })); // for form data
app.use(express.json({ limit: "10mb" })); // for JSON body including uploaded image preview data
app.use(methodOverride("_method"));

// Session & Flash
const sessionOption = {
  secret: "mysupersecretcode",
  resave: false,
  saveUninitialized: false, // better security
  cookie: {
    expires: Date.now() + 7 * 24 * 60 * 60 * 1000,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    httpOnly: true,
  },
};

app.use(session(sessionOption));
app.use(flash());

// Passport Auth Setup
app.use(passport.initialize());
app.use(passport.session());
passport.use(new LocalStrategy(User.authenticate()));
passport.serializeUser(User.serializeUser());
passport.deserializeUser(User.deserializeUser());

// ✅ Global Middleware (User + Flash + Stripe key)
app.use((req, res, next) => {
  res.locals.currUser = req.user || null;
  res.locals.success = req.flash("success");
  res.locals.error = req.flash("error");
  res.locals.stripePublishableKey = process.env.STRIPE_PUBLISHABLE_KEY;
  next();
});

// Routes
app.get("/", (req, res) => {
  res.render("home"); // ✅ better than sending plain text
});




app.use("/listings", listingsRouter);
app.use("/listings/:id/reviews", reviewsRouter);
app.use("/", userRoutes);
app.use("/payment", paymentRoutes);
app.use("/wallet", walletRoutes);
app.use("/bids", bidRoutes);
app.use("/api/ai", aiRoutes);

app.get("/indexing", (req, res) => {
  res.render("wallet/indexing", {
    balance: req.user ? req.user.walletBalance : 0
  });
});


// 404 Handler
app.all("*", (req, res, next) => {
  next(new ExpressError(404, "Page Not Found"));
});

// Global Error Handler
app.use((err, req, res, next) => {
  const { statusCode = 500, message = "Something went wrong!" } = err;
  res.status(statusCode).render("error.ejs", { message });
});

// Start Server
app.listen(8080, () => {
  console.log("🚀 Server running on http://localhost:8080");
});
