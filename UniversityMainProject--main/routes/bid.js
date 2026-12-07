const express = require("express");
const router = express.Router();
const Listing = require("../models/listing");
const { isLoggedIn } = require("../middleware");

// Place a bid (supports either absolute bidAmount or increment)
router.post("/:listingId", isLoggedIn, async (req, res) => {
  try {
    const { listingId } = req.params;
    const { bidAmount, increment } = req.body;

    const listing = await Listing.findById(listingId);
    if (!listing) {
      req.flash("error", "Listing not found");
      return res.redirect("/listings");
    }

    const now = new Date();
    if (listing.startTime && now < new Date(listing.startTime)) {
      req.flash("error", "Bidding has not started yet for this item.");
      return res.redirect(`/listings/${listingId}`);
    }
    if (listing.endTime && now > new Date(listing.endTime)) {
      req.flash("error", "Bidding has already ended for this item.");
      return res.redirect(`/listings/${listingId}`);
    }

    const currentHighest = listing.currentBid && listing.currentBid > 0
      ? listing.currentBid
      : listing.price;

    let nextBid = Number(bidAmount);
    if (increment && !isNaN(Number(increment))) {
      nextBid = currentHighest + Number(increment);
    }

    if (isNaN(nextBid) || nextBid <= currentHighest) {
      req.flash("error", `Bid must be higher than the current bid (₹${currentHighest}).`);
      return res.redirect(`/listings/${listingId}`);
    }

    listing.currentBid = nextBid;
    listing.bids.push({
      amount: nextBid,
      bidder: req.user._id,
    });

    await listing.save();

    req.flash("success", `Your bid of ₹${nextBid.toLocaleString("en-IN")} has been placed!`);
    res.redirect(`/listings/${listingId}`);
  } catch (err) {
    console.error(err);
    req.flash("error", "Something went wrong while placing the bid");
    res.redirect("/listings");
  }
});

module.exports = router;
