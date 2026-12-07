const express = require("express");
const router = express.Router();
const stripe = process.env.STRIPE_SECRET_KEY
  ? require("stripe")(process.env.STRIPE_SECRET_KEY)
  : null;
const User = require("../models/user");
const { isLoggedIn } = require("../middleware");
require("dotenv").config();

// Wallet home page
router.get("/", isLoggedIn, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.redirect("/login");
    res.render("wallet/indexing", { balance: user.walletBalance || 0 });
  } catch (err) {
    console.error("Wallet Page Error:", err.message);
    res.redirect("/");
  }
});

// Show Add Funds Page
router.get("/add", isLoggedIn, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.redirect("/login");
    res.render("wallet/add", { balance: user.walletBalance || 0 });
  } catch (err) {
    console.error("Wallet Add Page Error:", err.message);
    res.redirect("/wallet");
  }
});

// Add money to wallet (Stripe checkout)
router.post("/add", isLoggedIn, async (req, res) => {
  try {
    const amount = Number(req.body.amount);
    const wantsJson =
      req.xhr ||
      (req.headers.accept && req.headers.accept.includes("application/json")) ||
      req.is("application/json");

    if (!amount || amount <= 0) {
      if (wantsJson) return res.status(400).json({ error: "Invalid amount" });
      req.flash("error", "Please enter a valid amount greater than ₹0.");
      return res.redirect("/wallet/add");
    }

    if (!stripe) {
      if (wantsJson) return res.status(500).json({ error: "Stripe not configured" });
      req.flash("error", "Stripe payment gateway is not configured.");
      return res.redirect("/wallet");
    }

    const BASE_URL = process.env.BASE_URL || `${req.protocol}://${req.get("host")}`;

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "inr",
            product_data: { name: "AuctionEase Wallet Top-up" },
            unit_amount: Math.round(amount * 100),
          },
          quantity: 1,
        },
      ],
      success_url: `${BASE_URL}/wallet/success?amount=${amount}`,
      cancel_url: `${BASE_URL}/wallet/cancel`,
    });

    if (wantsJson) {
      return res.status(200).json({ id: session.id, url: session.url });
    }
    return res.redirect(303, session.url);
  } catch (err) {
    console.error("Wallet Add Funds Error:", err.message);
    req.flash("error", "Failed to initiate wallet top-up.");
    res.redirect("/wallet");
  }
});

// Success: update wallet balance
router.get("/success", isLoggedIn, async (req, res) => {
  try {
    const amount = Number(req.query.amount) || 0;
    const user = await User.findById(req.user._id);
    if (!user) return res.redirect("/login");

    if (amount > 0) {
      user.walletBalance = (user.walletBalance || 0) + amount;
      await user.save();
    }

    res.render("wallet/successpaid", {
      amount,
      balance: user.walletBalance,
    });
  } catch (err) {
    console.error("Wallet Success Error:", err.message);
    res.redirect("/wallet/cancel");
  }
});

// Cancel page
router.get("/cancel", (req, res) => {
  res.render("payment/cancle");
});

// Pay using wallet balance
router.post("/pay", isLoggedIn, async (req, res) => {
  try {
    const price = Number(req.body.price);
    if (!price || price <= 0) {
      return res.status(400).json({ error: "Invalid price" });
    }

    const user = await User.findById(req.user._id);
    if (!user) return res.status(401).json({ error: "User not found" });

    if ((user.walletBalance || 0) < price) {
      return res.status(400).json({ error: "Insufficient wallet balance" });
    }

    user.walletBalance -= price;
    await user.save();

    res.json({
      success: true,
      message: "Payment successful from wallet",
      remainingBalance: user.walletBalance,
    });
  } catch (err) {
    console.error("Wallet Payment Error:", err.message);
    res.status(500).json({ error: "Wallet payment failed" });
  }
});

module.exports = router;
