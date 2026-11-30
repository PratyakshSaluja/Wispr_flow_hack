// Shared contracts. Every module (data, query, voice engine, UI) codes against these.

export type Status =
  | 'pending' // placed, not shipped yet
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'ndr' // failed delivery attempt, parcel still with the courier
  | 'rto' // on its way back to the seller
  | 'rto_delivered' // back at the warehouse
  | 'cancelled';

export type Payment = 'cod' | 'prepaid';
export type Channel = 'shopify' | 'amazon';
export type Courier = 'Delhivery' | 'Shiprocket' | 'Shadowfax' | 'ElasticRun';

export interface Scan {
  at: string; // ISO
  text: string;
  place: string;
}

export interface Order {
  id: number; // 10001 upwards
  placedAt: string; // ISO
  customer: string;
  city: string;
  state: string;
  payment: Payment;
  channel: Channel;
  sku: string;
  product: string;
  qty: number;
  amount: number; // rupees
  status: Status;
  courier: Courier;
  awb: string;
  attempts: number; // delivery attempts so far
  lastScanAt: string; // ISO; equals placedAt while pending
  reason?: string; // why the last attempt failed (ndr, rto, rto_delivered)
  scans: Scan[]; // oldest first
}

export interface Product {
  sku: string;
  name: string;
  price: number;
  stock: number;
  keywords: string[]; // lowercase words a person would say for it, e.g. ['rug', 'rugs', 'jute']
}

export type AdChannel = 'meta' | 'amazon' | 'whatsapp';
export interface Campaign {
  id: string;
  channel: AdChannel;
  name: string;
  spend: number;
  revenue: number;
  orders: number;
}

// ---------- screens and filters ----------

export type Page = 'overview' | 'orders' | 'deliveries' | 'inventory' | 'campaigns' | 'report' | 'journeys' | 'returns' | 'cart';
export type ListPage = 'orders' | 'deliveries';
export type Tag = 'reattempt' | 'call';
export type SortKey = 'date.desc' | 'date.asc' | 'amount.desc' | 'amount.asc' | 'attempts.desc';
export type GroupKey = 'city' | 'courier' | 'product' | 'payment' | 'status';
/** 'today' | 'yesterday' | 'this_week' | 'last_week' | 'this_month' | 'last_month' | '<n>d' (last n days, e.g. '7d') */
export type RangeKey = string;

/** Filters of the Orders and Deliveries lists. Every field lives in the URL query string. */
export interface Filters {
  status?: Status[];
  courier?: Courier;
  pay?: Payment;
  channel?: Channel;
  city?: string;
  product?: string; // sku
  range?: RangeKey;
  attempts?: number; // minimum attempts
  min?: number; // minimum amount
  max?: number; // maximum amount
  stuck?: boolean; // open parcel with no scan for 3+ days
  tag?: Tag;
  sort?: SortKey;
  group?: GroupKey;
}
export type FilterKey = keyof Filters;

// ---------- voice engine ----------

export type Control =
  | 'help'
  | 'clear' // drop every filter on this screen
  | 'back' // undo the last step (browser history)
  | 'close' // close the order panel
  | 'dark'
  | 'light'
  | 'export' // download the current list as CSV
  | 'repeat' // say the last reply again
  | 'mute'
  | 'unmute'
  | 'down'
  | 'up'
  | 'next' // next order when the panel is open, else next page
  | 'prev';

export type Ask = 'count' | 'revenue' | 'rto_rate' | 'top';

export type Command =
  | {
      kind: 'list';
      page: ListPage;
      set: Filters;
      unset: FilterKey[];
      /** replace = a fresh question; merge = a follow-up that narrows or changes the current list */
      mode: 'replace' | 'merge';
      ask?: Ask;
    }
  | { kind: 'order'; id: number; ask?: 'why' | 'where' }
  | { kind: 'nth'; n: number } // open the nth row on screen; -1 = last
  | { kind: 'nav'; page: Page; params: Record<string, string> }
  | { kind: 'control'; what: Control }
  | { kind: 'tag'; tag: Tag }
  | { kind: 'remove'; keys: FilterKey[] }
  // WhatsApp journeys (src/journeys). create/edit/status change saved data.
  | { kind: 'journey_create'; said: string } // the sentence that describes the journey
  | { kind: 'journey_edit'; said: string } // a change to the open journey (?j=<id>)
  | { kind: 'journey_status'; status: 'live' | 'paused' | 'deleted' } // acts on the open journey
  | { kind: 'journey_preview' } // who would have got the open journey
  | { kind: 'journey_open'; name: string } // '' = the journeys list, else the journey whose name best matches
  // WhatsApp campaigns (src/broadcasts), one-off sends to a group. create/edit/status change saved data.
  | { kind: 'broadcast_create'; said: string }
  | { kind: 'broadcast_edit'; said: string } // a change to the open campaign (/campaigns?c=<id>)
  | { kind: 'broadcast_status'; status: 'scheduled' | 'sent' | 'draft' | 'deleted'; sendAt?: string } // sendAt ISO when scheduled
  | { kind: 'broadcast_preview' } // who gets the open campaign
  | { kind: 'broadcast_open'; name: string } // '' = the campaigns page, else the campaign whose name best matches
  // Self-contained modules (src/returns, src/cart). Each module parses its own sentences into an
  // act + args and runs them itself; the engine only routes. See src/returns/voice.ts, src/cart/voice.ts.
  | ModCommand
  | { kind: 'unknown' };

export interface ModCommand {
  kind: 'mod';
  mod: 'returns' | 'cart';
  act: string; // module-defined verb, e.g. 'show', 'open', 'approve'
  args: Record<string, string>;
}

export interface ParseContext {
  page: Page;
  filters: Filters; // filters currently on screen (empty object off the list pages)
  drawerOpen: boolean; // an order panel is open
  journeyId?: string; // the journey open on the journeys page (URL param `j`)
  broadcastId?: string; // the WhatsApp campaign open on the campaigns page (URL param `c`)
  params?: URLSearchParams; // the whole query string on screen; the returns and cart modules read their own state from it
}

export type Effect =
  | { type: 'export' }
  | { type: 'theme'; value: 'dark' | 'light' }
  | { type: 'scroll'; dir: 'up' | 'down' }
  | { type: 'tag'; ids: number[]; tag: Tag }
  | { type: 'voice'; on: boolean }
  | { type: 'repeat' }
  | { type: 'help' }
  /** A journey was saved by execute (already in the journeys store); for toasts and highlights. */
  | { type: 'journey'; id: string; change: 'created' | 'edited' | 'live' | 'paused' | 'deleted' }
  /** A WhatsApp campaign was saved by execute (already in the broadcasts store). */
  | { type: 'broadcast'; id: string; change: 'created' | 'edited' | 'scheduled' | 'sent' | 'draft' | 'deleted' };

/** What running a command produces. The UI navigates, applies the effect, shows and speaks the reply. */
export interface Outcome {
  ok: boolean;
  reply: string; // one or two short sentences, written to be spoken aloud
  url?: string; // path + query to navigate to, e.g. '/deliveries?status=ndr&pay=cod'
  back?: boolean; // go back one step in history instead of navigating
  effect?: Effect;
}

export interface ExecEnv {
  page: Page;
  params: URLSearchParams; // current query string
  tags: ReadonlyMap<number, Tag>;
}
