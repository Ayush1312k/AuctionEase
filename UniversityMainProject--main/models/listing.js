const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const Review = require("./review");

const listingSchema = new Schema({
  listingType: {
    type: String,
    enum: ["auction", "direct"],
    default: "auction",
  },
  title: {
    type: String,
    required: true,
  },
  description: String,
  category: {
    type: String,
    default: "Electronics",
  },
  brand: {
    type: String,
    default: "Other",
  },
  condition: {
    type: String,
    enum: ["New", "Used", "Refurbished"],
    default: "Used",
  },
  image: {
    type: String,
    default:
      "https://images.unsplash.com/photo-1523275335684-37898b6baf30?q=80&w=1200&auto=format&fit=crop",
    set: (v) =>
      v === ""
        ? "https://images.unsplash.com/photo-1523275335684-37898b6baf30?q=80&w=1200&auto=format&fit=crop"
        : v,
  },
  images: {
    type: [String],
    default: [],
  },
  price: {
    type: Number,
    required: true,
    min: 0,
  },
  currentBid: {
    type: Number,
    default: function () {
      return this.price || 0;
    },
  },
  bids: [
    {
      amount: {
        type: Number,
        required: true,
      },
      bidder: {
        type: Schema.Types.ObjectId,
        ref: "User",
      },
      createdAt: {
        type: Date,
        default: Date.now,
      },
    },
  ],
  location: String,
  country: String,
  startTime: {
    type: Date,
    required: function () {
      return this.listingType !== "direct";
    },
  },
  endTime: {
    type: Date,
    required: function () {
      return this.listingType !== "direct";
    },
  },
  reviews: [
    {
      type: Schema.Types.ObjectId,
      ref: "Review",
    },
  ],
  owner: {
    type: Schema.Types.ObjectId,
    ref: "User",
  },
});

listingSchema.post("findOneAndDelete", async (listing) => {
  if (listing) {
    await Review.deleteMany({ _id: { $in: listing.reviews } });
  }
});

const Listing = mongoose.model("Listing", listingSchema);
module.exports = Listing;
