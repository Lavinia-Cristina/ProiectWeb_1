/**
 * src/services/offerService.js
 * Motor de evaluare a ofertelor pe server (Happy Hour, 2+1, procent pe categorie)
 * cu prioritate configurabilă și non-cumulare la nivel de articol (D-004).
 */

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function isHourInRange(hour, startHour, endHour) {
  if (!Number.isInteger(startHour) || !Number.isInteger(endHour)) return false;
  if (startHour === endHour) return true;
  if (startHour < endHour) {
    return hour >= startHour && hour < endHour;
  }
  // Suport pentru intervale peste miezul nopții (ex. 22 -> 02)
  return hour >= startHour || hour < endHour;
}

function isDayInActiveDays(dayOfWeek, activeDays) {
  if (!Array.isArray(activeDays) || activeDays.length === 0) return true;
  return activeDays.includes(dayOfWeek);
}

function normalizeOffer(row) {
  const parsedDays = parseJsonArray(row.active_days)
    .map(d => Number(d))
    .filter(d => Number.isInteger(d) && d >= 0 && d <= 6);
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    priority: Number(row.priority || 0),
    target_categories: parseJsonArray(row.target_categories),
    target_dish_ids: parseJsonArray(row.target_dish_ids),
    discount_percent: Number(row.discount_percent || 0),
    start_hour: row.start_hour === null || row.start_hour === undefined ? null : Number(row.start_hour),
    end_hour: row.end_hour === null || row.end_hour === undefined ? null : Number(row.end_hour),
    active_days: parsedDays.length > 0 ? parsedDays : [0, 1, 2, 3, 4, 5, 6],
    active: Number(row.active) === 1 || row.active === true ? 1 : 0
  };
}

function matchesDish(offer, dish) {
  const byDish = offer.target_dish_ids.includes(dish.id);
  const byCat = offer.target_categories.includes(dish.category);
  return byDish || byCat;
}

function computeOfferDiscount(offer, dishPrice, quantity, hour, dayOfWeek) {
  if (offer.type === 'happy_hour') {
    if (!isDayInActiveDays(dayOfWeek, offer.active_days)) return 0;
    if (!isHourInRange(hour, offer.start_hour, offer.end_hour)) return 0;
    if (offer.discount_percent <= 0) return 0;
    return round2(dishPrice * quantity * (offer.discount_percent / 100));
  }

  if (offer.type === 'two_plus_one') {
    if (!isDayInActiveDays(dayOfWeek, offer.active_days)) return 0;
    if (quantity < 3) return 0;
    const freeUnits = Math.floor(quantity / 3);
    return round2(freeUnits * dishPrice);
  }

  if (offer.type === 'category_percent') {
    if (!isDayInActiveDays(dayOfWeek, offer.active_days)) return 0;
    if (offer.discount_percent <= 0) return 0;
    return round2(dishPrice * quantity * (offer.discount_percent / 100));
  }

  return 0;
}

class OfferService {
  /**
   * Evaluează toate ofertele pentru un singur articol de comandă.
   * Aplică non-cumulare: doar oferta eligibilă cu prioritatea cea mai mare câștigă.
   *
   * @param {object} params
   * @param {{ id: string, name?: string, category: string, price: number }} params.dish
   * @param {number} params.quantity
   * @param {number} [params.extrasTotalPerUnit=0]
   * @param {number|null} [params.extrasTotal=null]
   * @param {Array<object>} [params.offers=[]]
   * @param {Date} [params.now=new Date()]
   */
  static evaluateItemOffer({ dish, quantity, extrasTotalPerUnit = 0, extrasTotal = null, offers = [], now = new Date() }) {
    const evalDate = now instanceof Date ? now : new Date(now);
    const hour = evalDate.getHours();
    const dayOfWeek = evalDate.getDay();
    const dishBaseSubtotal = round2(Number(dish.price) * quantity);
    const extrasSubtotal = extrasTotal !== null && extrasTotal !== undefined
      ? round2(Number(extrasTotal))
      : round2(Number(extrasTotalPerUnit) * quantity);
    const baseSubtotal = round2(dishBaseSubtotal + extrasSubtotal);

    const eligible = [];
    for (const rawOffer of offers) {
      const offer = normalizeOffer(rawOffer);
      if (offer.active !== 1) continue;
      if (!matchesDish(offer, dish)) continue;
      const discountAmount = computeOfferDiscount(offer, Number(dish.price), quantity, hour, dayOfWeek);
      if (discountAmount > 0) {
        eligible.push({
          id: offer.id,
          name: offer.name,
          type: offer.type,
          priority: offer.priority,
          discount_percent: offer.discount_percent,
          discount_amount: discountAmount
        });
      }
    }

    eligible.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      if (b.discount_amount !== a.discount_amount) return b.discount_amount - a.discount_amount;
      return a.id.localeCompare(b.id);
    });

    const winner = eligible.length > 0 ? eligible[0] : null;
    const skipped = eligible.length > 1 ? eligible.slice(1) : [];
    const discountAmount = winner ? Math.min(dishBaseSubtotal, winner.discount_amount) : 0;
    const finalSubtotal = round2(baseSubtotal - discountAmount);

    return {
      base_subtotal: baseSubtotal,
      discount_amount: round2(discountAmount),
      final_subtotal: finalSubtotal,
      applied_offer: winner ? { ...winner, discount_amount: round2(discountAmount) } : null,
      skipped_offers: skipped
    };
  }

  /**
   * Evaluează ofertele pentru toate articolele unei comenzi (non-cumulare per articol).
   */
  static evaluateOrderOffers({ items = [], offers = [], now = new Date() }) {
    const evaluatedItems = [];
    let baseTotal = 0;
    let discountTotal = 0;
    let finalTotal = 0;
    const appliedOffersMap = new Map();

    for (const item of items) {
      const res = OfferService.evaluateItemOffer({
        dish: item.dish,
        quantity: item.quantity,
        extrasTotalPerUnit: item.extrasTotalPerUnit || 0,
        extrasTotal: item.extrasTotal,
        offers,
        now
      });
      baseTotal = round2(baseTotal + res.base_subtotal);
      discountTotal = round2(discountTotal + res.discount_amount);
      finalTotal = round2(finalTotal + res.final_subtotal);

      if (res.applied_offer) {
        const prev = appliedOffersMap.get(res.applied_offer.id);
        if (prev) {
          prev.discount_amount = round2(prev.discount_amount + res.applied_offer.discount_amount);
        } else {
          appliedOffersMap.set(res.applied_offer.id, { ...res.applied_offer });
        }
      }

      evaluatedItems.push({
        ...item,
        ...res
      });
    }

    return {
      items: evaluatedItems,
      base_total: baseTotal,
      discount_total: discountTotal,
      final_total: finalTotal,
      applied_offers: Array.from(appliedOffersMap.values())
    };
  }

  /**
   * Returnează ofertele cu indicator dacă sunt active în acest moment (pentru UI).
   */
  static annotateOffersStatus(offers = [], now = new Date()) {
    const evalDate = now instanceof Date ? now : new Date(now);
    const hour = evalDate.getHours();
    const dayOfWeek = evalDate.getDay();
    return offers.map(raw => {
      const o = normalizeOffer(raw);
      const dayOk = isDayInActiveDays(dayOfWeek, o.active_days);
      const isCurrentlyActive = o.active === 1 && dayOk && (
        o.type !== 'happy_hour' || isHourInRange(hour, o.start_hour, o.end_hour)
      );
      return {
        ...o,
        currently_active: isCurrentlyActive
      };
    });
  }
}

module.exports = OfferService;
