/* Shared order adapter. The static page supplies an in-memory transport.
   The local HTTP edition supplies a loopback transport instead. */
const Dispatch = (() => {
  'use strict';

  function quoteFor(cartons, service) {
    if (!Number.isInteger(cartons) || cartons < 1 || cartons > 12) return null;
    if (service !== 'ground' && service !== 'air') return null;
    const [first, extra] = service === 'ground' ? [850, 325] : [1750, 675];
    return { cartons, service, currency: 'USD', cents: first + extra * (cartons - 1) };
  }

  function readQuote(data) {
    const q = data && quoteFor(data.cartons, data.service);
    if (!q || data.cents !== q.cents || data.currency !== q.currency) return null;
    return q;
  }

  function fromFrame(event, source) {
    const message = event.data;
    if (!source || event.source !== source || event.origin !== 'null') return null;
    if (message?.type !== 'parcel.quote.v1') return null;
    return readQuote(message.quote);
  }

  function order(orderId, quote) {
    return { type: 'order.paid.v1', eventId: 'paid-' + orderId, orderId, quote };
  }

  // A webhook may be retried under a new delivery ID, so use the order as the key.
  async function webhook(event, sendShipment, dropFirstReply = false) {
    const quote = readQuote(event?.quote);
    if (!quote || event?.type !== 'order.paid.v1' ||
        typeof event.eventId !== 'string' || !/^[a-zA-Z0-9-]{1,48}$/.test(event.eventId) ||
        typeof event.orderId !== 'string' || !/^DB-[A-Z0-9]{4,12}$/.test(event.orderId)) {
      return { status: 422, result: 'invalid_order' };
    }
    const shipment = {
      reference: event.orderId,
      packages: quote.cartons,
      serviceCode: quote.service === 'ground' ? 'GND' : 'AIR',
      freightCents: quote.cents
    };
    try {
      return await sendShipment(shipment, dropFirstReply);
    } catch {
      return { status: 503, result: 'reply_missing' };
    }
  }

  // Local fulfillment fixture. One synchronous insert per order reference.
  function warehouse() {
    const rows = new Map();
    function create(body) {
      const { reference, packages, serviceCode, freightCents } = body;
      const existing = rows.get(reference);
      if (existing) {
        if (existing.packages !== packages || existing.serviceCode !== serviceCode ||
            existing.freightCents !== freightCents) {
          return { status: 409, result: 'order_changed' };
        }
        return { status: 200, result: 'reused', shipmentId: existing.shipmentId };
      }
      const shipmentId = 'S-' + String(rows.size + 1).padStart(4, '0');
      rows.set(reference, { packages, serviceCode, freightCents, shipmentId });
      return { status: 201, result: 'created', shipmentId };
    }
    function inspect(reference) {
      const found = rows.get(reference);
      return found ? { count: 1, ...found } : { count: 0 };
    }
    return { create, inspect };
  }

  function simulate() {
    const store = warehouse();
    function send(body, drop) {
      const reply = store.create(body);
      if (drop && reply.status === 201) throw new Error('Lost warehouse reply');
      return reply;
    }
    return {
      deliver: (data, drop) => webhook(data, send, drop),
      inspect: id => store.inspect(id)
    };
  }

  return { fromFrame, quoteFor, order, webhook, warehouse, simulate };
})();
if (typeof module !== 'undefined') module.exports = Dispatch;
