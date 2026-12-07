const express = require("express");
const router = express.Router();
const Listing = require("../models/listing");

const AI_API_URL = process.env.AI_API_URL || "http://127.0.0.1:5000";

function fallbackSellerPredict({ condition = "Used", description_length = 80, similar_items = 3 }) {
  const base = 3500;
  const condMult = condition === "New" ? 1.3 : condition === "Refurbished" ? 1.05 : 0.85;
  const descBonus = Math.min(description_length * 6, 1200);
  const start = Math.round((base * condMult + descBonus) / 50) * 50;
  const max = Math.round((start * (1.45 + Math.min(similar_items, 5) * 0.05)) / 50) * 50;
  return {
    suggested_start_bid: start,
    estimated_max_bid: max,
    source: "fallback",
  };
}

function fallbackBuyerRecommend({ current_bid = 1000, bids_count = 0, hours_remaining = 24 }) {
  const step = Math.max(50, Math.round((current_bid * 0.05) / 10) * 10);
  const urgency = hours_remaining <= 2 ? 1.5 : hours_remaining <= 12 ? 1.2 : 1.0;
  const recommended_bid = Math.round(current_bid + step * urgency);
  const estimated_fair_max = Math.round(current_bid * 1.35);
  return {
    recommended_bid,
    estimated_fair_max,
    win_probability: Math.max(35, Math.min(88, 76 - bids_count * 3)),
    deal_status: bids_count < 3 ? "Great Deal" : "Fair Value",
    insight: "AI fallback estimate (start Flask AI server on port 5000 for live XGBoost predictions).",
    source: "fallback",
  };
}

// POST /api/ai/predict (Seller-side price suggestion)
router.post("/predict", async (req, res) => {
  try {
    const {
      title = "",
      image_url = "",
      image_data = "",
      category = "Electronics",
      brand = "NoBrand",
      condition = "Used",
      item_age_months,
      description_length = 80,
      seller_rating = 4.5,
      historical_views = 250,
    } = req.body;

    const similar_items = await Listing.countDocuments({ category });

    const payload = {
      title,
      image_url,
      image_data,
      category,
      brand,
      condition,
      item_age_months: item_age_months ?? (condition === "New" ? 0 : 12),
      description_length: Number(description_length) || 80,
      seller_rating: Number(seller_rating) || 4.5,
      historical_views: Number(historical_views) || 250,
      similar_items,
    };

    try {
      const response = await fetch(`${AI_API_URL}/predict`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error("Flask AI returned error");
      const data = await response.json();
      return res.json({ ...data, similar_items, source: "xgboost" });
    } catch {
      return res.json({ ...fallbackSellerPredict(payload), similar_items });
    }
  } catch (err) {
    console.error("AI Predict Error:", err.message);
    res.status(500).json({ error: "Failed to compute AI price prediction" });
  }
});

// POST /api/ai/recommend-bid/:listingId (Buyer-side AI Bid Advisor)
router.post("/recommend-bid/:listingId", async (req, res) => {
  try {
    const listing = await Listing.findById(req.params.listingId).populate("reviews");
    if (!listing) {
      return res.status(404).json({ error: "Listing not found" });
    }

    const current_bid = listing.currentBid && listing.currentBid > 0 ? listing.currentBid : listing.price;
    const similar_items = await Listing.countDocuments({
      category: listing.category || "Electronics",
      _id: { $ne: listing._id },
    });

    const ratings = (listing.reviews || [])
      .map((r) => Number(r.rating))
      .filter((n) => !isNaN(n));
    const seller_rating = ratings.length
      ? ratings.reduce((a, b) => a + b, 0) / ratings.length
      : 4.5;

    const hours_remaining = listing.endTime
      ? Math.max(0, (new Date(listing.endTime).getTime() - Date.now()) / (1000 * 60 * 60))
      : 24;

    const payload = {
      title: listing.title || "",
      category: listing.category || "Electronics",
      brand: listing.brand || "NoBrand",
      condition: listing.condition || "Used",
      item_age_months: listing.condition === "New" ? 0 : 12,
      description_length: (listing.description || "").length,
      seller_rating: Number(seller_rating.toFixed(1)),
      historical_views: 250 + (listing.bids ? listing.bids.length * 25 : 0),
      similar_items,
      current_bid,
      bids_count: listing.bids ? listing.bids.length : 0,
      hours_remaining: Number(hours_remaining.toFixed(2)),
    };

    try {
      const response = await fetch(`${AI_API_URL}/recommend-bid`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(6500),
      });
      if (!response.ok) throw new Error("Flask AI returned error");
      const data = await response.json();
      return res.json({ ...data, source: "xgboost" });
    } catch {
      return res.json(fallbackBuyerRecommend(payload));
    }
  } catch (err) {
    console.error("AI Recommend Bid Error:", err.message);
    res.status(500).json({ error: "Failed to generate AI bid recommendation" });
  }
});

module.exports = router;
