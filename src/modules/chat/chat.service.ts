import { Property } from '../../db/models/index.js';
import type { PropertyType } from '../../db/enums.js';
import type { ChatInput } from './chat.schema.js';

const CITIES = ['Gurgaon', 'Noida', 'Delhi', 'Faridabad'] as const;
type City = (typeof CITIES)[number];

const CRORE = 10_000_000;
const LAKH = 100_000;

type Criteria = {
  city: City | null;
  locality: string | null;
  propertyType: PropertyType | null;
  bhk: number | null;
  minPrice: number | null;
  maxPrice: number | null;
};

type HomeRow = {
  id: string;
  title: string;
  propertyType: string;
  city: string;
  locality: string;
  bhk: number | null;
  bhkConfigurations: number[] | null;
  askingPrice: number | string;
  estimatedMinPrice: number | string | null;
  estimatedMaxPrice: number | string | null;
  trustScore: number | null;
};

export type ChatHome = {
  id: string;
  title: string;
  city: string;
  locality: string;
  propertyType: string;
  bhk: number | null;
  priceLabel: string;
  trustScore: number | null;
  path: string;
};

export type ChatLink = { label: string; path: string };

export type ChatReply = {
  reply: string;
  homes: ChatHome[];
  match: 'exact' | 'similar' | 'none';
  links: ChatLink[];
};

function canonicalCity(value: string): City | null {
  const key = value.trim().toLowerCase();
  if (key === 'gurgaon' || key === 'gurugram') return 'Gurgaon';
  if (key === 'noida') return 'Noida';
  if (key === 'delhi' || key === 'new delhi') return 'Delhi';
  if (key === 'faridabad') return 'Faridabad';
  return null;
}

function money(amount: number, unit: string): number {
  const u = unit.toLowerCase();
  if (u.startsWith('cr') || u.startsWith('करोड़') || u.startsWith('करोड')) return Math.round(amount * CRORE);
  return Math.round(amount * LAKH);
}

function parseMoneyIn(text: string, into: Criteria): void {
  const range =
    /(\d+(?:\.\d+)?)\s*(crore|crores|cr|lakh|lakhs|lac|lacs|लाख|करोड़|करोड)\s*(?:to|-|–|से)\s*(\d+(?:\.\d+)?)\s*(crore|crores|cr|lakh|lakhs|lac|lacs|लाख|करोड़|करोड)/i.exec(
      text,
    );
  if (range) {
    into.minPrice = money(Number(range[1]), range[2]);
    into.maxPrice = money(Number(range[3]), range[4]);
    return;
  }

  const under =
    /(?:under|below|upto|up to|within|max|less than|के तहत|से कम|तक)\s*₹?\s*(\d+(?:\.\d+)?)\s*(crore|crores|cr|lakh|lakhs|lac|lacs|लाख|करोड़|करोड)/i.exec(
      text,
    );
  if (under) {
    into.minPrice = null;
    into.maxPrice = money(Number(under[1]), under[2]);
    return;
  }

  const around =
    /(?:around|about|near|approx|लगभग)\s*₹?\s*(\d+(?:\.\d+)?)\s*(crore|crores|cr|lakh|lakhs|lac|lacs|लाख|करोड़|करोड)/i.exec(
      text,
    );
  if (around) {
    const mid = money(Number(around[1]), around[2]);
    into.minPrice = Math.round(mid * 0.8);
    into.maxPrice = Math.round(mid * 1.2);
    return;
  }

  const plain =
    /₹?\s*(\d+(?:\.\d+)?)\s*(crore|crores|cr|lakh|lakhs|lac|lacs|लाख|करोड़|करोड)/i.exec(text);
  if (plain) {
    into.minPrice = null;
    into.maxPrice = money(Number(plain[1]), plain[2]);
  }
}

function parseType(text: string): PropertyType | null {
  const t = text.toLowerCase();
  if (/\b(apartment|apartments|flat|flats)\b/.test(t)) return 'APARTMENT';
  if (/\bvillas?\b/.test(t)) return 'VILLA';
  if (/\b(independent house|kothi|builder floor)\b/.test(t)) return 'INDEPENDENT_HOUSE';
  if (/\bplots?\b/.test(t)) return 'PLOT';
  if (/\bcommercial\b/.test(t)) return 'COMMERCIAL';
  if (/\bsociet(?:y|ies)\b/.test(t)) return 'SOCIETY';
  return null;
}

function parseMessage(text: string, localities: string[]): Partial<Criteria> & { clearLocality?: boolean; clearType?: boolean } {
  const next: Partial<Criteria> & { clearLocality?: boolean; clearType?: boolean } = {};
  const lower = text.toLowerCase();

  for (const city of CITIES) {
    if (lower.includes(city.toLowerCase()) || (city === 'Gurgaon' && lower.includes('gurugram'))) {
      next.city = city;
    }
  }

  const bhk = /(\d)\s*(?:bhk|b\.h\.k|bedroom)/i.exec(text);
  if (bhk) next.bhk = Number(bhk[1]);

  const type = parseType(text);
  if (type) next.propertyType = type;
  if (/\b(any type|koi bhi type)\b/i.test(text)) next.clearType = true;

  const budget: Criteria = {
    city: null,
    locality: null,
    propertyType: null,
    bhk: null,
    minPrice: null,
    maxPrice: null,
  };
  parseMoneyIn(text, budget);
  if (budget.minPrice != null) next.minPrice = budget.minPrice;
  if (budget.maxPrice != null) next.maxPrice = budget.maxPrice;

  if (/\b(any locality|any area|koi bhi area|koi bhi locality)\b/i.test(text)) {
    next.clearLocality = true;
  } else {
    const sorted = [...localities].sort((a, b) => b.length - a.length);
    const hit = sorted.find((name) => name.length >= 4 && lower.includes(name.toLowerCase()));
    if (hit) next.locality = hit;
  }

  return next;
}

function criteriaFrom(messages: ChatInput['messages'], localities: string[]): Criteria {
  const criteria: Criteria = {
    city: null,
    locality: null,
    propertyType: null,
    bhk: null,
    minPrice: null,
    maxPrice: null,
  };

  for (const message of messages) {
    if (message.role !== 'user') continue;
    const parsed = parseMessage(message.content, localities);
    if (parsed.city) criteria.city = parsed.city;
    if (parsed.clearLocality) criteria.locality = null;
    else if (parsed.locality) criteria.locality = parsed.locality;
    if (parsed.clearType) criteria.propertyType = null;
    else if (parsed.propertyType) criteria.propertyType = parsed.propertyType;
    if (parsed.bhk) criteria.bhk = parsed.bhk;
    if (parsed.minPrice != null || parsed.maxPrice != null) {
      criteria.minPrice = parsed.minPrice ?? null;
      criteria.maxPrice = parsed.maxPrice ?? null;
    }
  }

  return criteria;
}

function hasSearch(criteria: Criteria): boolean {
  return Boolean(
    criteria.city ||
      criteria.locality ||
      criteria.propertyType ||
      criteria.bhk ||
      criteria.minPrice ||
      criteria.maxPrice,
  );
}

function homePrice(row: HomeRow): number | null {
  if (row.propertyType === 'SOCIETY' && row.estimatedMinPrice && row.estimatedMaxPrice) {
    const min = Number(row.estimatedMinPrice);
    const max = Number(row.estimatedMaxPrice);
    if (min > 0 && max >= min) return Math.round((min + max) / 2);
  }
  const asking = Number(row.askingPrice);
  return asking > 0 ? asking : null;
}

function priceLabel(row: HomeRow): string {
  if (row.propertyType === 'SOCIETY' && row.estimatedMinPrice && row.estimatedMaxPrice) {
    return `${formatInr(Number(row.estimatedMinPrice))} – ${formatInr(Number(row.estimatedMaxPrice))}`;
  }
  const price = homePrice(row);
  return price ? formatInr(price) : 'Price on request';
}

function formatInr(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);
}

function bhkMatches(row: HomeRow, bhk: number, slack = 0): boolean {
  const configs = Array.isArray(row.bhkConfigurations) ? row.bhkConfigurations.map(Number) : [];
  if (configs.some((value) => Math.abs(value - bhk) <= slack)) return true;
  if (row.bhk == null) return false;
  return Math.abs(Number(row.bhk) - bhk) <= slack;
}

function cityMatches(row: HomeRow, city: City): boolean {
  return canonicalCity(row.city) === city;
}

function localityMatches(row: HomeRow, locality: string): boolean {
  return row.locality.toLowerCase().includes(locality.toLowerCase());
}

function priceMatches(price: number | null, criteria: Criteria, stretch = 1): boolean {
  if (price == null) return false;
  if (criteria.minPrice == null && criteria.maxPrice == null) return true;
  const min = criteria.minPrice == null ? 0 : criteria.minPrice / stretch;
  const max = criteria.maxPrice == null ? Number.POSITIVE_INFINITY : criteria.maxPrice * stretch;
  return price >= min && price <= max;
}

function isExact(row: HomeRow, criteria: Criteria): boolean {
  const price = homePrice(row);
  if (criteria.city && !cityMatches(row, criteria.city)) return false;
  if (criteria.propertyType && row.propertyType !== criteria.propertyType) return false;
  if (criteria.bhk && !bhkMatches(row, criteria.bhk)) return false;
  if (criteria.locality && !localityMatches(row, criteria.locality)) return false;
  if ((criteria.minPrice != null || criteria.maxPrice != null) && !priceMatches(price, criteria)) return false;
  return true;
}

function similarScore(row: HomeRow, criteria: Criteria): number {
  let score = 0;
  const price = homePrice(row);
  if (criteria.city) score += cityMatches(row, criteria.city) ? 5 : 0;
  if (criteria.propertyType) score += row.propertyType === criteria.propertyType ? 3 : 0;
  if (criteria.bhk) {
    if (bhkMatches(row, criteria.bhk)) score += 4;
    else if (bhkMatches(row, criteria.bhk, 1)) score += 2;
  }
  if (criteria.locality) score += localityMatches(row, criteria.locality) ? 4 : 0;
  if (criteria.minPrice != null || criteria.maxPrice != null) {
    if (priceMatches(price, criteria)) score += 4;
    else if (priceMatches(price, criteria, 1.35)) score += 2;
  }
  return score;
}

function toCard(row: HomeRow): ChatHome {
  return {
    id: row.id,
    title: row.title,
    city: row.city,
    locality: row.locality,
    propertyType: row.propertyType,
    bhk: row.bhk,
    priceLabel: priceLabel(row),
    trustScore: row.trustScore,
    path: `/properties/${row.id}`,
  };
}

function wantsHindi(text: string): boolean {
  return (
    /[\u0900-\u097F]/.test(text) ||
    /\b(chahiye|dikhao|batao|btao|mujhe|muje|ghar|mein|kya|kitne|janna|jaanna|bata|samjhao)\b/i.test(text)
  );
}

function latestUserText(messages: ChatInput['messages']): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user') return messages[i].content;
  }
  return '';
}

function isVisitAsk(text: string): boolean {
  return /\b(site visit|book a visit|schedule a visit|visit book|visit schedule|mujhe visit|visit chahiye)\b/i.test(
    text,
  );
}

function isVerifiedAsk(text: string): boolean {
  return /\b(verified|verification|title guarantee|documents?|inspection)\b/i.test(text);
}

function isEmiAsk(text: string): boolean {
  return /\b(emi|e\.m\.i|loan|interest|किस्त|ईएमआई)\b/i.test(text);
}

function isFollowUp(text: string): boolean {
  return /\b(similar|milti julti|koi aur|aur dikhao|show more|dusra|dusri|more options)\b/i.test(text);
}

function toolLinks(text: string): ChatLink[] {
  const links: ChatLink[] = [];
  if (isEmiAsk(text) || /\baffordab/i.test(text)) {
    links.push({ label: 'Affordability calculator', path: '/affordability' });
  }
  if (/\bstamp duty\b/i.test(text)) links.push({ label: 'Stamp duty calculator', path: '/stamp-duty' });
  if (/\bprice insight/i.test(text)) links.push({ label: 'Price insights', path: '/price-insights' });
  return links;
}

function emiReply(hindi: boolean): ChatReply {
  return {
    reply: hindi
      ? 'Haan, EMI dekhni hai na. Koi bhi ghar kholo, us page par Check EMI hai. Rate aur kitne saal ka loan hai, woh wahin badal sakte ho. Agar pehle yeh dekhna hai ki income se kitne tak ka ghar banega, Affordability wala page khol lo.'
      : 'Yeah, you can check the EMI on the home itself. Open it and tap Check EMI, then change the rate and the years if you want. If you would rather start from your salary, the Affordability page does that.',
    homes: [],
    match: 'none',
    links: [{ label: 'Affordability', path: '/affordability' }],
  };
}

function spokenMoney(value: number): string {
  if (value >= CRORE) {
    const crore = value / CRORE;
    const text = Number.isInteger(crore) ? String(crore) : crore.toFixed(1).replace(/\.0$/, '');
    return `${text} crore`;
  }
  if (value >= LAKH) {
    const lakh = value / LAKH;
    const text = Number.isInteger(lakh) ? String(lakh) : lakh.toFixed(1).replace(/\.0$/, '');
    return `${text} lakh`;
  }
  return formatInr(value);
}

function typeLabel(type: PropertyType): string {
  if (type === 'APARTMENT') return 'flat';
  if (type === 'INDEPENDENT_HOUSE') return 'independent house';
  return type.toLowerCase();
}

function spokenAsk(criteria: Criteria, hindi: boolean): string {
  const place =
    criteria.locality && criteria.city
      ? `${criteria.locality}, ${criteria.city}`
      : criteria.city || criteria.locality || '';
  const home = [criteria.bhk ? `${criteria.bhk} BHK` : '', criteria.propertyType ? typeLabel(criteria.propertyType) : '']
    .filter(Boolean)
    .join(' ');
  let budget = '';
  if (criteria.minPrice && criteria.maxPrice) {
    budget = hindi
      ? `${spokenMoney(criteria.minPrice)} se ${spokenMoney(criteria.maxPrice)}`
      : `${spokenMoney(criteria.minPrice)} to ${spokenMoney(criteria.maxPrice)}`;
  } else if (criteria.maxPrice) {
    budget = hindi ? `${spokenMoney(criteria.maxPrice)} tak` : `under ${spokenMoney(criteria.maxPrice)}`;
  } else if (criteria.minPrice) {
    budget = hindi ? `${spokenMoney(criteria.minPrice)} se upar` : `above ${spokenMoney(criteria.minPrice)}`;
  }

  if (hindi) {
    return [place ? `${place} mein` : '', home, budget].filter(Boolean).join(' ');
  }
  return [home, place ? `in ${place}` : '', budget].filter(Boolean).join(' ');
}

function rankSimilar(rows: HomeRow[], criteria: Criteria): HomeRow[] {
  return rows
    .map((row) => ({ row, score: similarScore(row, criteria) }))
    .filter((item) => item.score >= 2)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.row);
}

function pickSimilar(rows: HomeRow[], criteria: Criteria): { homes: HomeRow[]; widenedCity: boolean } {
  if (criteria.city) {
    const inCity = rankSimilar(
      rows.filter((row) => cityMatches(row, criteria.city!)),
      criteria,
    );
    if (inCity.length) return { homes: inCity.slice(0, 4), widenedCity: false };
    const elsewhere = rankSimilar(rows, { ...criteria, city: null });
    return {
      homes: (elsewhere.length ? elsewhere : rows).slice(0, 4),
      widenedCity: true,
    };
  }
  return { homes: rankSimilar(rows, criteria).slice(0, 4), widenedCity: false };
}

function intro(hindi: boolean): ChatReply {
  return {
    reply: hindi
      ? 'Haan, bolo. Gurgaon, Noida, Delhi ya Faridabad, kitne BHK chahiye, aur budget kitna hai?'
      : 'Hey. Which city are you looking in, how many BHK, and what’s the budget?',
    homes: [],
    match: 'none',
    links: [],
  };
}

function humanReason(criteria: Criteria, rows: HomeRow[], widenedCity: boolean, hindi: boolean): string {
  if (widenedCity && criteria.city) {
    return hindi ? `${criteria.city} mein abhi nahi mila` : `nothing in ${criteria.city} right now`;
  }
  const budgetOff =
    (criteria.minPrice != null || criteria.maxPrice != null) &&
    rows.some((row) => !priceMatches(homePrice(row), criteria));
  if (budgetOff) return hindi ? 'is budget mein nahi mila, thoda upar ke hain' : 'nothing in that budget, these are a bit higher';
  if (criteria.bhk && rows.some((row) => !bhkMatches(row, criteria.bhk!))) {
    return hindi ? 'usi BHK ka nahi mila, paas wale hain' : 'not that exact BHK, these are close';
  }
  if (criteria.locality && rows.some((row) => !localityMatches(row, criteria.locality!))) {
    return hindi ? 'usi area mein nahi mila' : 'not in that exact area';
  }
  return hindi ? 'bilkul waisa nahi mila' : 'not an exact match';
}

export const chatService = {
  async reply(input: ChatInput): Promise<ChatReply> {
    const latest = latestUserText(input.messages);
    const hindi = wantsHindi(latest);
    const links = toolLinks(latest);
    const latestCriteria = criteriaFrom([{ role: 'user', content: latest }], []);
    const latestIsSearch = hasSearch(latestCriteria);

    if (isVisitAsk(latest) && !latestIsSearch) {
      return {
        reply: hindi
          ? 'Visit main yahan se fix nahi kar paungi. Ghar kholo, wahan Request this property hai. Buyer account se ho jata hai.'
          : 'I can’t lock a visit from here. Open the home and tap Request this property. You’ll need a buyer account.',
        homes: [],
        match: 'none',
        links,
      };
    }

    if (isEmiAsk(latest) && !latestIsSearch) {
      return emiReply(hindi);
    }

    if (!latestIsSearch && !isFollowUp(latest) && isVerifiedAsk(latest)) {
      return {
        reply: hindi
          ? 'Verified ka matlab yeh hai ki papers dekh liye gaye hain aur site bhi check ho chuki hai. Title ki guarantee nahi hai. Paisa dene se pehle apna lawyer zaroor rakhna.'
          : 'Verified just means the papers were checked and someone visited the site before it went live. It isn’t a title guarantee, so keep your own lawyer before you pay.',
        homes: [],
        match: 'none',
        links,
      };
    }

    if (!latestIsSearch && !isFollowUp(latest)) {
      if (links.length) {
        return {
          reply: hindi
            ? 'Haan, woh alag page par hai. Neeche link hai, amount daal ke dekh lo.'
            : 'That’s on its own page. The link is below, just put the amount in.',
          homes: [],
          match: 'none',
          links,
        };
      }
      return intro(hindi);
    }

    const found = await Property.findAll({
      where: { listingStatus: 'LIVE', verificationStatus: 'VERIFIED' },
      attributes: [
        'id',
        'title',
        'propertyType',
        'city',
        'locality',
        'bhk',
        'bhkConfigurations',
        'askingPrice',
        'estimatedMinPrice',
        'estimatedMaxPrice',
        'trustScore',
      ],
      order: [['updatedAt', 'DESC']],
      limit: 200,
    });
    const rows = found.map((item) => item.get({ plain: true }) as HomeRow);

    const localities = [...new Set(rows.map((row) => row.locality).filter(Boolean))];
    const criteria = criteriaFrom(input.messages, localities);
    const searching = hasSearch(criteria);

    if (!searching && isVerifiedAsk(latest)) {
      return {
        reply: hindi
          ? 'Verified ka matlab yeh hai ki papers dekh liye gaye hain aur site bhi check ho chuki hai. Title ki guarantee nahi hai. Paisa dene se pehle apna lawyer zaroor rakhna.'
          : 'Verified just means the papers were checked and someone visited the site before it went live. It isn’t a title guarantee, so keep your own lawyer before you pay.',
        homes: [],
        match: 'none',
        links,
      };
    }

    if (!searching) {
      if (links.length) {
        return {
          reply: hindi
            ? 'Haan, woh alag page par hai. Neeche link hai, amount daal ke dekh lo.'
            : 'That’s on its own page. The link is below, just put the amount in.',
          homes: [],
          match: 'none',
          links,
        };
      }
      return intro(hindi);
    }

    const exact = rows.filter((row) => isExact(row, criteria)).slice(0, 4);
    const ask = spokenAsk(criteria, hindi);

    if (exact.length) {
      const count = hindi
        ? exact.length === 1
          ? 'ek ghar hai'
          : `${exact.length} ghar hain`
        : exact.length === 1
          ? 'one home'
          : `${exact.length} homes`;
      return {
        reply: hindi
          ? `Ye lo. ${ask ? `${ask}, ` : ''}${count}. Neeche dekh lo.`
          : `Here you go. ${count}${ask ? `, ${ask}` : ''}. Have a look.`,
        homes: exact.map(toCard),
        match: 'exact',
        links,
      };
    }

    const similar = pickSimilar(rows, criteria);
    if (!similar.homes.length) {
      return {
        reply: hindi
          ? `${ask ? `${ask} mein ` : ''}abhi koi ghar nahi hai. Budget thoda badha do, ya doosra sheher batao.`
          : `Nothing up right now${ask ? ` ${ask}` : ''}. Try a higher budget, or another city.`,
        homes: [],
        match: 'none',
        links: [{ label: 'Browse listings', path: '/browse' }, ...links],
      };
    }

    const because = humanReason(criteria, similar.homes, similar.widenedCity, hindi);
    return {
      reply: hindi
        ? `${ask ? `${ask}. ` : ''}${because.charAt(0).toUpperCase()}${because.slice(1)}. Yeh dekh lo.`
        : `${ask ? `${ask}. ` : ''}${because.charAt(0).toUpperCase()}${because.slice(1)}. These are the closest ones.`,
      homes: similar.homes.map(toCard),
      match: 'similar',
      links,
    };
  },
};
