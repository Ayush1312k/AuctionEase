from flask import Flask, request, jsonify
import joblib
import pandas as pd
from flask_cors import CORS
import os
import re
import io
import base64
import requests

try:
    from PIL import Image, ImageStat, ImageFilter
except ImportError:
    Image = None
    ImageStat = None
    ImageFilter = None

try:
    from duckduckgo_search import DDGS
except ImportError:
    DDGS = None

app = Flask(__name__)
CORS(app)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
start_model = joblib.load(os.path.join(BASE_DIR, 'start_bid_model.pkl'))
max_model = joblib.load(os.path.join(BASE_DIR, 'max_bid_model.pkl'))


def _build_feature_df(data):
    """Build a single-row DataFrame matching the trained XGBoost pipeline schema."""
    return pd.DataFrame([{
        'category': data.get('category', 'Electronics'),
        'brand': data.get('brand', 'NoBrand'),
        'condition': data.get('condition', 'Used'),
        'item_age_months': float(data.get('item_age_months', 12)),
        'description_length': float(data.get('description_length', 80)),
        'seller_rating': float(data.get('seller_rating', 4.5)),
        'historical_views': float(data.get('historical_views', 250)),
        'similar_items': float(data.get('similar_items', 3)),
    }])


def analyze_item_image(image_url='', title='', condition='Used', image_data=''):
    """Analyze product image locally using Pillow from either base64 upload or URL — no API key needed."""
    if (not image_url and not image_data) or not Image:
        return None

    try:
        img_bytes = None
        if image_data:
            b64_part = image_data.split(',', 1)[1] if ',' in image_data else image_data
            img_bytes = base64.b64decode(b64_part)
        elif image_url:
            resp = requests.get(image_url, timeout=5)
            if resp.status_code == 200 and resp.content:
                img_bytes = resp.content

        if not img_bytes:
            return None

        img = Image.open(io.BytesIO(img_bytes)).convert('RGB')
        width, height = img.size
        megapixels = (width * height) / 1_000_000.0

        # Brightness & contrast via luminance
        gray = img.convert('L')
        stat = ImageStat.Stat(gray)
        brightness = stat.mean[0]       # 0-255
        contrast = stat.stddev[0]       # higher = richer detail

        # Sharpness / edge detail via Laplacian-like edge filter
        edges = gray.filter(ImageFilter.FIND_EDGES)
        sharpness = ImageStat.Stat(edges).mean[0]

        # Score components (0.0 - 1.0)
        res_score = min(1.0, megapixels / 0.8)
        light_score = 1.0 - min(1.0, abs(brightness - 135.0) / 135.0)
        sharp_score = min(1.0, sharpness / 25.0)
        contrast_score = min(1.0, contrast / 55.0)

        quality_score = round(
            (res_score * 0.30) + (light_score * 0.25) + (sharp_score * 0.25) + (contrast_score * 0.20),
            2
        )
        quality_score = max(0.35, min(0.98, quality_score))

        # Infer visual presentation quality
        notes_parts = [f"{width}x{height}px"]
        if sharpness >= 14:
            notes_parts.append("sharp detail")
        else:
            notes_parts.append("soft/blurry")

        if 75 <= brightness <= 200:
            notes_parts.append("well-lit")
        else:
            notes_parts.append("low/harsh lighting")

        visual_condition = condition or 'Used'
        return {
            'detected_item': title or 'Product Photo',
            'visual_condition': visual_condition,
            'condition_score': quality_score,
            'visual_price_estimate': None,
            'visual_notes': f"Local CV scan ({', '.join(notes_parts)}).",
            'method': 'pillow-cv'
        }
    except Exception as e:
        print(f"Local image analysis warning: {e}")
        return None


def search_market_prices(title, brand='', condition='Used'):
    """Search the web via DuckDuckGo for live INR market prices of an item."""
    if not DDGS or not title:
        return None

    brand_part = '' if not brand or brand == 'NoBrand' else brand
    query = f"{brand_part} {title} {condition} price India".strip()
    prices = []
    sources = []

    try:
        with DDGS() as ddgs:
            results = ddgs.text(query, max_results=5)
            for r in results:
                text = f"{r.get('title', '')} {r.get('body', '')}"
                matches = re.findall(r"(?:₹|Rs\.?\s*|INR\s*)([\d,]{3,9})", text, re.IGNORECASE)
                for m in matches:
                    val = float(m.replace(',', ''))
                    if 100 <= val <= 1000000:
                        prices.append(val)
                if r.get('href'):
                    sources.append({
                        'title': (r.get('title') or 'Web Result')[:70],
                        'url': r.get('href')
                    })
    except Exception as e:
        print(f"Web search warning: {e}")
        return None

    if not prices and not sources:
        return None

    if prices:
        prices_sorted = sorted(prices)
        market_avg = round(sum(prices_sorted) / len(prices_sorted), 2)
        market_min = prices_sorted[0]
        market_max = prices_sorted[-1]
    else:
        market_avg = None
        market_min = None
        market_max = None

    return {
        'query': query,
        'market_avg': market_avg,
        'market_min': market_min,
        'market_max': market_max,
        'sources': sources[:3]
    }


@app.route('/health', methods=['GET'])
def health():
    return jsonify({
        'status': 'ok',
        'service': 'AuctionEase AI Bidding API',
        'web_search_enabled': DDGS is not None,
        'vision_enabled': Image is not None,
        'vision_mode': 'local-pillow-cv'
    })


@app.route('/predict', methods=['POST'])
def predict():
    """Seller-side AI: suggest starting & max bid using XGBoost + Web Search + Local Image CV."""
    data = request.get_json(silent=True) or {}
    try:
        input_df = _build_feature_df(data)
        start_price = float(start_model.predict(input_df)[0])
        max_price = float(max_model.predict(input_df)[0])

        image_analysis = analyze_item_image(
            data.get('image_url', ''),
            data.get('title', ''),
            data.get('condition', 'Used'),
            data.get('image_data', '')
        )

        market_data = search_market_prices(
            data.get('title', ''),
            data.get('brand', ''),
            data.get('condition', 'Used')
        )

        # Blend XGBoost prediction with live web market average when available
        if market_data and market_data.get('market_avg'):
            web_avg = market_data['market_avg']
            start_price = (start_price * 0.4) + (web_avg * 0.6 * 0.65)
            max_price = (max_price * 0.4) + (web_avg * 0.6 * 1.15)

        # Adjust start & max bid using local image quality/presentation score (0.85x to 1.15x)
        if image_analysis:
            quality_factor = 0.85 + (0.30 * image_analysis['condition_score'])
            start_price *= quality_factor
            max_price *= quality_factor

        if max_price < start_price:
            max_price = round(start_price * 1.25, 2)

        return jsonify({
            'suggested_start_bid': round(max(start_price, 100.0), 2),
            'estimated_max_bid': round(max(max_price, 150.0), 2),
            'market_data': market_data,
            'image_analysis': image_analysis
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 400


@app.route('/recommend-bid', methods=['POST'])
def recommend_bid():
    """Buyer-side AI: recommend next optimal bid, win probability, deal rating, and web sources."""
    data = request.get_json(silent=True) or {}
    try:
        input_df = _build_feature_df(data)
        predicted_start = float(start_model.predict(input_df)[0])
        predicted_max = float(max_model.predict(input_df)[0])

        market_data = search_market_prices(
            data.get('title', ''),
            data.get('brand', ''),
            data.get('condition', 'Used')
        )

        if market_data and market_data.get('market_avg'):
            web_avg = market_data['market_avg']
            predicted_start = (predicted_start * 0.4) + (web_avg * 0.6 * 0.65)
            predicted_max = (predicted_max * 0.4) + (web_avg * 0.6 * 1.15)

        if predicted_max < predicted_start:
            predicted_max = predicted_start * 1.25

        current_bid = float(data.get('current_bid', predicted_start))
        bids_count = int(data.get('bids_count', 0))
        hours_remaining = float(data.get('hours_remaining', 24))

        base_step = max(50.0, round(current_bid * 0.04, -1))
        if hours_remaining <= 2:
            urgency_multiplier = 1.5
        elif hours_remaining <= 12:
            urgency_multiplier = 1.2
        else:
            urgency_multiplier = 1.0

        recommended_bid = round(current_bid + base_step * urgency_multiplier, 2)

        ratio = current_bid / max(predicted_max, 1.0)
        if ratio < 0.65:
            deal_status = 'Great Deal'
            win_prob = min(92, max(60, int(85 - bids_count * 2)))
            insight = 'Current bid is well below the AI + web market ceiling. Strong value opportunity!'
        elif ratio <= 0.95:
            deal_status = 'Fair Value'
            win_prob = min(78, max(40, int(68 - bids_count * 1.5)))
            insight = 'Bidding is in a healthy market range. A measured increment keeps you competitive.'
        else:
            deal_status = 'High Competition'
            win_prob = min(55, max(20, int(45 - bids_count)))
            insight = 'Price is near or above the estimated market max. Bid cautiously to avoid overpaying.'

        return jsonify({
            'recommended_bid': recommended_bid,
            'estimated_fair_max': round(predicted_max, 2),
            'estimated_start_value': round(predicted_start, 2),
            'win_probability': win_prob,
            'deal_status': deal_status,
            'insight': insight,
            'market_data': market_data
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 400


@app.route('/', methods=['GET'])
def home():
    return "🧠 AI Bidding API is running!"


if __name__ == '__main__':
    app.run(debug=True, port=5000)
