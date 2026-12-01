/**
 * Small, honest lexicon for the LOCAL intent preview.
 * This is a keyword heuristic, not a language model. It exists so the voice desk is
 * useful offline and so the UI contract (intent → entities → clarification) is
 * exercised before a real NLU provider is connected.
 */

export const HINDI_NUMBERS: Record<string, number> = {
  ek: 1, one: 1, do: 2, two: 2, teen: 3, tin: 3, three: 3, char: 4, chaar: 4, four: 4,
  paanch: 5, panch: 5, five: 5, chhe: 6, chhah: 6, cheh: 6, six: 6, saat: 7, seven: 7,
  aath: 8, eight: 8, nau: 9, nine: 9, das: 10, dus: 10, ten: 10,
  gyarah: 11, barah: 12, terah: 13, chaudah: 14, pandrah: 15, bees: 20, pachees: 25, tees: 30, pachaas: 50, fifty: 50, sau: 100,
};

/** Spoken names for products. Keys are lowercase; matched as whole words. */
export const PRODUCT_ALIASES: Record<string, string[]> = {
  p1: ['maggi', 'noodles', 'noodle', 'magi'],
  p2: ['fortune', 'oil', 'tel', 'sunflower'],
  p3: ['tata', 'salt', 'namak'],
  p4: ['aashirvaad', 'ashirvad', 'atta', 'aata', 'flour'],
  p5: ['parle', 'parle-g', 'parleg', 'biscuit', 'biscuits'],
  p6: ['sugar', 'chini', 'cheeni', 'shakkar'],
};

export const UNIT_WORDS = ['carton', 'cartons', 'bag', 'bags', 'tin', 'tins', 'case', 'cases', 'box', 'boxes', 'peti', 'bori', 'dabba', 'packet', 'packets', 'pkt', 'kg'];

export const ORDER_WORDS = /order\s*(karo|kar|karna|kardo|kar do|dena|de do)?|book\s*(karo|kar)?|mangao|mangwao|mangwana|bhejo|chahiye|chaiye|place|add to (my )?order|bhej do|de do|dena/i;
export const STOCK_WORDS = /stock\s*(mein|me|mai|में)?\s*(add|jodo|jod do)|add\s+.*\s+(to )?stock|restock|stock\s*(badhao|update)|(received|purchase)\b/i;
export const QUERY_WORDS = /dikhao|dikha|batao|bataiye|bata do|kitna|kitne|kya|kaunsa|kaun sa|show|list|status|how much|how many|what|which|check|dekho|balance|pending|bakaya|baaki|outstanding/i;
export const BALANCE_WORDS = /balance|pending|bakaya|baaki|baki|outstanding|owe|due|hisaab|hisab|bill|payment/i;
export const OFFER_WORDS = /offer|scheme|discount|free|chhoot|chhut/i;
export const DELIVERY_WORDS = /deliver|delivered|delivery|pahunch|missing|damage|damaged|toot|tut|kam hai|short|discrepan/i;
export const ORDER_STATUS_WORDS = /order|orders|ordar/i;
export const CANCEL_WORDS = /cancel|radd|hata do|hatao/i;
