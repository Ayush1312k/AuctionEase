# AuctionEase

An AI-assisted online auction and direct-sale marketplace built with **Node.js, Express, MongoDB, EJS**, and a **Python Flask + XGBoost** pricing microservice.

## Features
- **Live Auctions & Direct Sale**: Bid in real time with countdowns, or buy/sell immediately at fixed prices on `/listings/direct`.
- **Collectibles Showcase**: Dedicated `/listings/collectibles` page for valuables and rare items, with free-text category support for any category.
- **Image Uploads**: Multi-photo uploads (`multer`) stored in `public/uploads/`.
- **AI Price Suggest & Bid Advisor**:
  - XGBoost start/max bid prediction (`start_bid_model.pkl`, `max_bid_model.pkl`).
  - Live INR market price lookup via DuckDuckGo (`duckduckgo-search`).
  - Local computer-vision photo quality scan via Pillow (no API key required).
- **Payments & Wallet**: Stripe Checkout, digital wallet balance, and downloadable PDF invoices (`pdfkit`).

## Setup & Running

### 1. Python AI Microservice
```bash
cd ai_bidding_app_mac/ai_bidding_app_mac
pip install -r requirements.txt
python app.py
```
Runs on `http://127.0.0.1:5000`.

### 2. Node.js Web Application
1. Ensure MongoDB is running locally (`mongodb://127.0.0.1:27017/finalproject`).
2. Copy `UniversityMainProject--main/.env.example` to `UniversityMainProject--main/.env` and add your Stripe test keys.
3. Install dependencies and start the server:
```bash
cd UniversityMainProject--main
npm install
node app.js
```
Runs on `http://localhost:8080`.
