const express = require("express");
const router = express.Router();
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const mongoose = require("mongoose");
const Listing = require("../models/listing");
const { isLoggedIn, isOwner } = require("../middleware");
const wrapAsync = require("../utils/wrapAsync");

const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
const stripePublishableKey = process.env.STRIPE_PUBLISHABLE_KEY;
const stripe = stripeSecretKey ? require("stripe")(stripeSecretKey) : null;

// Multer storage for uploaded listing images
const uploadDir = path.join(__dirname, "../public/uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || ".jpg";
    const safeName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
    cb(null, safeName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed."));
    }
  },
});

// All Auction Listings (including Collectibles & custom categories)
router.get(
  "/",
  wrapAsync(async (req, res) => {
    const allListings = await Listing.find({ listingType: { $ne: "direct" } }).sort({ _id: -1 });
    res.render("listings/index", { allListings });
  })
);

// Direct Sale Marketplace (Fixed-Price, No Auction)
router.get(
  "/direct",
  wrapAsync(async (req, res) => {
    const directListings = await Listing.find({ listingType: "direct" }).sort({ _id: -1 });
    res.render("listings/direct", { directListings });
  })
);

// Valuables & Collectibles Page (Auctions + Direct Sale)
router.get(
  "/collectibles",
  wrapAsync(async (req, res) => {
    const collectibles = await Listing.find({
      category: { $regex: /collectible|antique|vintage|art|watch|coin|stamp|memorabilia/i },
    }).sort({ _id: -1 });
    res.render("listings/collectibles", { collectibles });
  })
);

// Direct Sale New Item Form
router.get("/direct/new", isLoggedIn, (req, res) => {
  res.render("listings/direct-new", { defaultCategory: req.query.category || "" });
});

// New auction listing form
router.get("/new", isLoggedIn, (req, res) => {
  res.render("listings/new", { defaultCategory: req.query.category || "" });
});

// Create new listing (auction or direct sale, supports 1 or multiple uploaded images)
router.post(
  "/",
  isLoggedIn,
  upload.array("listingImages", 5),
  wrapAsync(async (req, res) => {
    const listingData = req.body.listing || {};
    const isDirect = listingData.listingType === "direct";
    const basePrice = Number(listingData.price) || 0;
    const uploadedPaths = (req.files || []).map((f) => `/uploads/${f.filename}`);

    const newListing = new Listing({
      ...listingData,
      listingType: isDirect ? "direct" : "auction",
      price: basePrice,
      currentBid: basePrice,
      owner: req.user._id,
      ...(uploadedPaths.length > 0 && {
        image: uploadedPaths[0],
        images: uploadedPaths,
      }),
      ...(isDirect
        ? { startTime: undefined, endTime: undefined }
        : {
            startTime: listingData.startTime ? new Date(listingData.startTime) : new Date(),
            endTime: listingData.endTime
              ? new Date(listingData.endTime)
              : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          }),
    });

    await newListing.save();
    req.flash("success", isDirect ? "Direct sale product listed!" : "New auction listing created!");
    res.redirect(`/listings/${newListing._id}`);
  })
);

// Edit form
router.get(
  "/:id/edit",
  isLoggedIn,
  isOwner,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findById(id);
    if (!listing) {
      req.flash("error", "Listing not found!");
      return res.redirect("/listings");
    }
    res.render("listings/edit", { listing });
  })
);

// Update listing (optionally replaces images if new ones are uploaded)
router.put(
  "/:id",
  isLoggedIn,
  isOwner,
  upload.array("listingImages", 5),
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    const updateData = { ...(req.body.listing || {}) };
    if (updateData.startTime) updateData.startTime = new Date(updateData.startTime);
    if (updateData.endTime) updateData.endTime = new Date(updateData.endTime);

    const uploadedPaths = (req.files || []).map((f) => `/uploads/${f.filename}`);
    if (uploadedPaths.length > 0) {
      updateData.image = uploadedPaths[0];
      updateData.images = uploadedPaths;
    }

    await Listing.findByIdAndUpdate(id, updateData);
    req.flash("success", "Listing updated!");
    res.redirect(`/listings/${id}`);
  })
);

// Delete listing
router.delete(
  "/:id",
  isLoggedIn,
  isOwner,
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    await Listing.findByIdAndDelete(id);
    req.flash("success", "Listing deleted!");
    res.redirect("/listings");
  })
);

// Show single listing
router.get(
  "/:id",
  wrapAsync(async (req, res) => {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      req.flash("error", "Listing not found!");
      return res.redirect("/listings");
    }
    const listing = await Listing.findById(id)
      .populate("owner")
      .populate({
        path: "reviews",
        populate: { path: "author" },
      })
      .populate("bids.bidder");

    if (!listing) {
      req.flash("error", "Listing not found!");
      return res.redirect("/listings");
    }

    res.render("listings/show", {
      listing,
      currUser: req.user,
      stripePublishableKey,
    });
  })
);

// Stripe Checkout: Buy Now
router.post(
  "/:id/create-checkout-session",
  isLoggedIn,
  wrapAsync(async (req, res) => {
    if (!stripe) {
      return res.status(500).send("Stripe is not configured.");
    }

    const { id } = req.params;
    const listing = await Listing.findById(id);
    if (!listing) {
      return res.status(404).send("Listing not found");
    }

    const finalAmount = listing.currentBid || listing.price;
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "inr",
            product_data: {
              name: listing.title,
              description: listing.description || "AuctionEase Item",
            },
            unit_amount: Math.round(finalAmount * 100),
          },
          quantity: 1,
        },
      ],
      mode: "payment",
      success_url: `${req.protocol}://${req.get("host")}/listings/${listing._id}?success=true`,
      cancel_url: `${req.protocol}://${req.get("host")}/listings/${listing._id}?cancelled=true`,
    });

    res.redirect(303, session.url);
  })
);

module.exports = router;
