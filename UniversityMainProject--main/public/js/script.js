(() => {
  'use strict';

  // Bootstrap form validation
  const forms = document.querySelectorAll('.needs-validation');
  Array.from(forms).forEach((form) => {
    form.addEventListener(
      'submit',
      (event) => {
        if (!form.checkValidity()) {
          event.preventDefault();
          event.stopPropagation();
        }
        form.classList.add('was-validated');
      },
      false
    );
  });

  // -------------------------------
  // AI Price Suggestion Integration
  // -------------------------------
  function readFileAsDataUrl(file) {
    return new Promise((resolve) => {
      if (!file) return resolve('');
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
  }

  async function fetchPriceSuggestion() {
    const title = document.querySelector('input[name="listing[title]"]')?.value.trim() || '';
    const description = document.querySelector('textarea[name="listing[description]"]')?.value.trim() || '';
    const fileInput = document.getElementById('listing-image');
    const selectedFile = fileInput && fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;
    const image_data = await readFileAsDataUrl(selectedFile);
    const category = document.getElementById('category')?.value || document.querySelector('select[name="listing[category]"]')?.value || '';
    const brand = document.getElementById('brand')?.value || document.querySelector('select[name="listing[brand]"]')?.value || '';
    const condition = document.getElementById('condition')?.value || document.querySelector('select[name="listing[condition]"]')?.value || '';

    if (!title || !description || !category || !brand || !condition) {
      alert('Please fill in title, description, category, brand, and condition first.');
      return;
    }

    const meta = document.getElementById('ai-metadata');
    const sellerRating = meta ? parseFloat(meta.dataset.sellerRating || '4.5') : 4.5;
    const similarItems = meta ? parseInt(meta.dataset.similarItems || '3', 10) : 3;

    const productData = {
      title,
      image_data,
      category,
      brand,
      condition,
      item_age_months: condition === 'New' ? 0 : 12,
      description_length: description.length,
      seller_rating: sellerRating,
      historical_views: 250,
      similar_items: similarItems,
    };

    const aiBtn = document.getElementById('aiSuggestBtn');
    const originalText = aiBtn ? aiBtn.innerHTML : '';
    if (aiBtn) {
      aiBtn.disabled = true;
      aiBtn.innerHTML = '⏳ Predicting...';
    }

    try {
      const response = await fetch('/api/ai/predict', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(productData),
      });

      if (!response.ok) throw new Error('AI service failed');

      const data = await response.json();
      const startInput = document.getElementById('aiSuggestedStart');
      const maxInput = document.getElementById('aiSuggestedMax');

      if (data.suggested_start_bid !== undefined && data.estimated_max_bid !== undefined) {
        if (startInput) {
          startInput.value = `₹${data.suggested_start_bid}`;
          startInput.dispatchEvent(new Event('input'));
        }
        if (maxInput) {
          maxInput.value = `₹${data.estimated_max_bid}`;
        }

        const marketInfoEl = document.getElementById('aiMarketInfo');
        if (marketInfoEl) {
          let html = '';
          if (data.image_analysis) {
            const img = data.image_analysis;
            const scorePct = Math.round((img.condition_score || 0.75) * 100);
            html += `<div class="mt-2 small text-muted">📸 <strong>Vision Analysis:</strong> ${img.detected_item} (${img.visual_condition}, ${scorePct}% condition) — ${img.visual_notes}</div>`;
          }
          if (data.market_data && data.market_data.sources && data.market_data.sources.length) {
            const avgText = data.market_data.market_avg
              ? `Live Web Avg: <strong>₹${Number(data.market_data.market_avg).toLocaleString('en-IN')}</strong> (₹${Number(data.market_data.market_min).toLocaleString('en-IN')} – ₹${Number(data.market_data.market_max).toLocaleString('en-IN')})`
              : 'Live web sources checked';
            const links = data.market_data.sources
              .map((s) => `<a href="${s.url}" target="_blank" rel="noopener" class="text-primary text-decoration-underline">${s.title}</a>`)
              .join(' · ');
            html += `<div class="mt-1 small text-muted">🌐 ${avgText}<br/>Sources: ${links}</div>`;
          } else if (!html) {
            html += `<div class="mt-2 small text-muted">🤖 Estimated via ${data.source === 'xgboost' ? 'XGBoost model' : 'Smart Heuristic'}</div>`;
          }
          marketInfoEl.innerHTML = html;
        }
      } else {
        throw new Error('Unexpected AI response');
      }
    } catch (error) {
      console.error('Error fetching AI price suggestion:', error);
      alert('Could not reach AI Price Service (port 5000). Make sure the Python AI server is running.');
    } finally {
      if (aiBtn) {
        aiBtn.disabled = false;
        aiBtn.innerHTML = originalText;
      }
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    const aiBtn = document.getElementById('aiSuggestBtn');
    if (aiBtn) {
      aiBtn.addEventListener('click', fetchPriceSuggestion);
    }
  });
})();
