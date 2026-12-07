const express = require("express");
const router = express.Router();
const stripe = process.env.STRIPE_SECRET_KEY
  ? require("stripe")(process.env.STRIPE_SECRET_KEY)
  : null;
const PDFDocument = require("pdfkit");
require("dotenv").config();

let lastPaymentDetails = null;

// Create Stripe Checkout Session
router.post("/create-checkout-session", async (req, res) => {
  try {
    if (!stripe) {
      return res.status(500).json({ error: "Stripe is not configured" });
    }

    const { title, description, updatedPrice } = req.body;
    const amount = Number(updatedPrice);

    if (!title || isNaN(amount) || amount <= 0) {
      return res.status(400).json({ error: "Invalid payment data" });
    }

    const BASE_URL = process.env.BASE_URL || `${req.protocol}://${req.get("host")}`;

    lastPaymentDetails = {
      title,
      description: description || "AuctionEase Purchase",
      amount,
      timestamp: new Date().toLocaleString(),
    };

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "inr",
            product_data: {
              name: title,
              description: description || "AuctionEase Purchase",
            },
            unit_amount: Math.round(amount * 100),
          },
          quantity: 1,
        },
      ],
      success_url: `${BASE_URL}/payment/success`,
      cancel_url: `${BASE_URL}/payment/cancel`,
    });

    res.status(200).json({ id: session.id, url: session.url });
  } catch (err) {
    console.error("Stripe Session Error:", err.message);
    res.status(500).json({ error: "Failed to create Stripe session" });
  }
});

// Payment Success Page
router.get("/success", (req, res) => {
  res.render("payment/success", {
    paymentDetails: lastPaymentDetails,
  });
});

// Payment Cancel Page
router.get("/cancel", (req, res) => {
  res.render("payment/cancle");
});

// Download Invoice PDF
router.get("/download-invoice", (req, res) => {
  if (!lastPaymentDetails) {
    return res.status(404).send("No payment record found.");
  }

  const doc = new PDFDocument();
  const filename = `Invoice_${Date.now()}.pdf`;

  res.setHeader("Content-disposition", `attachment; filename="${filename}"`);
  res.setHeader("Content-type", "application/pdf");

  doc.pipe(res);

  doc.fontSize(24).text("AuctionEase Payment Invoice", { align: "center" });
  doc.moveDown();
  doc.fontSize(16).text(`Product: ${lastPaymentDetails.title}`);
  doc.text(`Description: ${lastPaymentDetails.description}`);
  doc.text(`Amount Paid: INR ${lastPaymentDetails.amount.toFixed(2)}`);
  doc.text(`Date: ${lastPaymentDetails.timestamp}`);
  doc.moveDown();
  doc.text("Thank you for your purchase!", { align: "center" });

  doc.end();
});

module.exports = router;
