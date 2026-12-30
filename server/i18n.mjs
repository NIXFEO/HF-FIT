// Server localization: English by default, French through Accept-Language.
// Technical values (verdict keys, kvSource, kinds) are never translated.

export const SERVER_LOCALES = ['en', 'fr'];
export const FALLBACK_LOCALE = 'en';

const messages = {
  fr: {
    // API and general errors
    'error.internal': 'Erreur interne',
    'error.hostNotAllowed': 'Hote non autorise',
    'error.requestNotAllowed': 'Requete non autorisee',
    'error.methodNotAllowed': 'methode non permise',
    'error.routeUnknown': 'route inconnue',
    'error.invalidUri': 'URI invalide',
    'error.forbidden': 'interdit',
    'error.fileNotFound': 'Fichier introuvable',
    'error.viteDev': 'Interface servie par Vite sur http://localhost:5173',
    'error.bodyTooLarge': 'Corps trop volumineux',
    'error.invalidJson': 'JSON invalide',
    'error.invalidId': 'Identifiant invalide',
    'error.searchTooLong': 'Recherche trop longue',
    'error.verdictUnknown': 'Filtre de compatibilite inconnu',
    'error.taskInvalid': 'Categorie invalide',
    'error.sortUnknown': 'Tri inconnu',
    'error.modelUnknown': 'Modele inconnu',
    'error.scanBusy': 'Un scan est deja en cours',
    'error.importBusy': 'Un import local est deja en cours',
    'error.tokenRejected': 'Token refuse par Hugging Face ({status})',
    'error.tokenNetwork': 'Impossible de verifier le token (reseau)',
    'error.machineUnknown': 'Machine inconnue',
    'error.machineLocal': 'Machine locale non supprimable',
    'error.operationUnknown': 'operation inconnue',
    'error.queryEmpty': 'Requete vide',
    'notify.test': 'Les notifications fonctionnent.',

    // Fit
    'params.unknown': 'taille ?',
    'params.billion': 'Md',
    'fit.unknownSize': 'Taille inconnue',
    'fit.unknownNote': 'Le nombre de parametres n est pas encore connu.',
    'fit.adapter': 'Adaptateur LoRA',
    'fit.adapterNote': 'Un adaptateur ne tourne pas seul : il s ajoute a son modele de base. Verifiez la compatibilite de ce modele.',
    'fit.adapterNoteBase': 'Un adaptateur ne tourne pas seul : il s ajoute a {base}. Verifiez la compatibilite de ce modele.',
    'fit.tier.gpu': 'Tient en VRAM',
    'fit.tier.tight': 'Juste en VRAM',
    'fit.tier.shared': 'Memoire unifiee',
    'fit.tier.hybrid': 'Hybride (offload)',
    'fit.tier.cpu': 'CPU seulement',
    'fit.tier.no': 'Trop gros',
    'fit.fileFallback': 'fichier',
    'fit.format.mlxEstimated': 'MLX estime',
    'fit.format.ggufEstimated': 'GGUF estime',
    'fit.native': 'Natif ~{bits} bits',
    'fit.speedNote': 'MoE sans taille active connue : vitesse non estimee.',
    'fit.note.hybrid': 'Deborde sur la RAM : ca marche, mais lent.',
    'fit.note.cpu': 'Trop gros pour le GPU : utilisable en CPU, tres lent.',
    'fit.note.no': 'Ne rentre ni en VRAM ni en RAM avec ce contexte.',
    'fit.installPrompt': 'Bonjour',

    // Validation
    'label.settings': 'Reglages',
    'label.minLikes': 'Likes minimum',
    'label.minDownloads': 'Telechargements minimum',
    'label.pollHours': 'Frequence',
    'label.contextTokens': 'Contexte',
    'label.machine': 'Machine',
    'label.name': 'Nom',
    'label.gpu': 'GPU',
    'label.ram': 'RAM',
    'label.vram': 'VRAM',
    'label.unified': 'Memoire unifiee',
    'label.bandwidth': 'Bande passante',
    'label.diskFree': 'Disque libre',
    'label.scan': 'Scan',
    'label.search': 'Recherche',
    'label.watchlist': 'Watchlist',
    'label.id': 'Identifiant',
    'label.events': 'Evenements',
    'label.localImport': 'Import local',
    'validate.invalid': '{label} invalide',
    'validate.string': '{label} doit etre une chaine',
    'validate.required': '{label} est requis',
    'validate.tooLong': '{label} est trop long',
    'validate.finite': '{label} doit etre un nombre fini',
    'validate.integer': '{label} doit etre un entier',
    'validate.range': '{label} hors limites',
    'validate.boolean': '{label} doit etre booleen',
    'validate.unknownSetting': 'Reglage inconnu : {key}',
    'validate.unknownMachineField': 'Champ machine inconnu : {key}',
    'validate.noMachineChange': 'Aucune modification machine',
    'validate.tokenInvalid': 'Token invalide',
    'validate.tokenTooLong': 'Token trop long',
    'validate.tasksInvalid': 'Categories invalides',
    'validate.taskInvalid': 'Categorie invalide',
    'validate.quantInvalid': 'Preference de quantification invalide',
    'validate.scanMode': 'Mode de scan inconnu',
    'validate.searchQueryEmpty': 'Requete de recherche vide',
    'validate.hfIdInvalid': 'Identifiant Hugging Face invalide',
    'validate.removeInvalid': 'Champ remove invalide',
    'validate.allInvalid': 'Champ all invalide',
    'validate.idsInvalid': 'Liste d identifiants invalide',
    'validate.tooManyIds': 'Trop d identifiants',
    'validate.importField': 'Champ import inconnu : {key}',
    'validate.refreshInvalid': 'Champ refresh invalide',
    'validate.limitInvalid': 'Limite invalide',

    // Hugging Face client
    'hf.unreachable': 'Hugging Face injoignable : {message}',
    'hf.tokenInvalid': 'Token Hugging Face invalide (401). Verifie le token dans Reglages.',
    'hf.forbidden': 'Acces refuse (403). Le modele est peut-etre protege.',
    'hf.rateLimited': 'Limite de requetes Hugging Face (429). Reessaie dans une minute.',
    'hf.httpStatus': 'Hugging Face a repondu {status}',

    // Local inventory
    'local.timeout': 'delai depasse',
    'local.unavailable': 'indisponible',
    'local.fetchUnavailable': 'fetch indisponible',
    'local.unexpectedFormat': 'format inattendu',
    'local.apiStopped': 'API arretee, modeles lus sur disque',

    // Scan
    'scan.connecting': 'Connexion a Hugging Face',
    'scan.search': 'Recherche « {query} »',
    'scan.readingCards': 'Lecture des fiches',
    'scan.backfill': 'Rattrapage de {done} fiche(s) sur {total}',
    'scan.unreadCards': '{count} fiche(s) non lue(s)',
    'scan.author': 'Auteur {author}',
    'scan.updatingList': 'Mise a jour de la liste',
    'scan.popular': 'Modeles populaires ({task})',
    'scan.newItems': 'Nouveautes ({task})',
    'scan.tooMany': 'Trop de nouveautes : scan partiel, watermark conserve',
    'scan.checking': 'Verification de {count} nouveau(x) modele(s)',
    'scan.updatesTitle': '{count} mise(s) a jour',
    'scan.newTitleOne': '{count} nouveau modele',
    'scan.newTitleMany': '{count} nouveaux modeles',
    'scan.eventUpdated': 'Modele mis a jour',
    'scan.eventWatch': 'Nouveau modele d un auteur suivi',
    'scan.eventNew': 'Nouveau modele',
  },
  en: {
    // API and general errors
    'error.internal': 'Internal error',
    'error.hostNotAllowed': 'Host not allowed',
    'error.requestNotAllowed': 'Request not allowed',
    'error.methodNotAllowed': 'Method not allowed',
    'error.routeUnknown': 'Unknown route',
    'error.invalidUri': 'Invalid URI',
    'error.forbidden': 'Forbidden',
    'error.fileNotFound': 'File not found',
    'error.viteDev': 'UI served by Vite at http://localhost:5173',
    'error.bodyTooLarge': 'Request body too large',
    'error.invalidJson': 'Invalid JSON',
    'error.invalidId': 'Invalid identifier',
    'error.searchTooLong': 'Search query too long',
    'error.verdictUnknown': 'Unknown compatibility filter',
    'error.taskInvalid': 'Invalid category',
    'error.sortUnknown': 'Unknown sort',
    'error.modelUnknown': 'Unknown model',
    'error.scanBusy': 'A scan is already running',
    'error.importBusy': 'A local import is already running',
    'error.tokenRejected': 'Token rejected by Hugging Face ({status})',
    'error.tokenNetwork': 'Could not verify the token (network)',
    'error.machineUnknown': 'Unknown machine',
    'error.machineLocal': 'The local machine cannot be removed',
    'error.operationUnknown': 'Unknown operation',
    'error.queryEmpty': 'Empty query',
    'notify.test': 'Notifications are working.',

    // Fit
    'params.unknown': 'size ?',
    'params.billion': 'B',
    'fit.unknownSize': 'Unknown size',
    'fit.unknownNote': 'The parameter count is not known yet.',
    'fit.adapter': 'LoRA adapter',
    'fit.adapterNote': 'An adapter does not run alone: it is added to its base model. Check that model instead.',
    'fit.adapterNoteBase': 'An adapter does not run alone: it is added to {base}. Check that model instead.',
    'fit.tier.gpu': 'Fits in VRAM',
    'fit.tier.tight': 'Tight fit in VRAM',
    'fit.tier.shared': 'Unified memory',
    'fit.tier.hybrid': 'Hybrid (offload)',
    'fit.tier.cpu': 'CPU only',
    'fit.tier.no': 'Too large',
    'fit.fileFallback': 'file',
    'fit.format.mlxEstimated': 'Estimated MLX',
    'fit.format.ggufEstimated': 'Estimated GGUF',
    'fit.native': 'Native ~{bits} bits',
    'fit.speedNote': 'MoE without a known active size: speed not estimated.',
    'fit.note.hybrid': 'Spills over into RAM: it works, but slowly.',
    'fit.note.cpu': 'Too large for the GPU: usable on CPU, very slow.',
    'fit.note.no': 'Fits in neither VRAM nor RAM with this context.',
    'fit.installPrompt': 'Hello',

    // Validation
    'label.settings': 'Settings',
    'label.minLikes': 'Minimum likes',
    'label.minDownloads': 'Minimum downloads',
    'label.pollHours': 'Frequency',
    'label.contextTokens': 'Context',
    'label.machine': 'Machine',
    'label.name': 'Name',
    'label.gpu': 'GPU',
    'label.ram': 'RAM',
    'label.vram': 'VRAM',
    'label.unified': 'Unified memory',
    'label.bandwidth': 'Bandwidth',
    'label.diskFree': 'Free disk',
    'label.scan': 'Scan',
    'label.search': 'Search',
    'label.watchlist': 'Watchlist',
    'label.id': 'Identifier',
    'label.events': 'Events',
    'label.localImport': 'Local import',
    'validate.invalid': 'Invalid {label}',
    'validate.string': '{label} must be a string',
    'validate.required': '{label} is required',
    'validate.tooLong': '{label} is too long',
    'validate.finite': '{label} must be a finite number',
    'validate.integer': '{label} must be an integer',
    'validate.range': '{label} is out of range',
    'validate.boolean': '{label} must be a boolean',
    'validate.unknownSetting': 'Unknown setting: {key}',
    'validate.unknownMachineField': 'Unknown machine field: {key}',
    'validate.noMachineChange': 'No machine changes',
    'validate.tokenInvalid': 'Invalid token',
    'validate.tokenTooLong': 'Token too long',
    'validate.tasksInvalid': 'Invalid categories',
    'validate.taskInvalid': 'Invalid category',
    'validate.quantInvalid': 'Invalid quantization preference',
    'validate.scanMode': 'Unknown scan mode',
    'validate.searchQueryEmpty': 'Empty search query',
    'validate.hfIdInvalid': 'Invalid Hugging Face identifier',
    'validate.removeInvalid': 'Invalid remove field',
    'validate.allInvalid': 'Invalid all field',
    'validate.idsInvalid': 'Invalid identifier list',
    'validate.tooManyIds': 'Too many identifiers',
    'validate.importField': 'Unknown import field: {key}',
    'validate.refreshInvalid': 'Invalid refresh field',
    'validate.limitInvalid': 'Invalid limit',

    // Hugging Face client
    'hf.unreachable': 'Could not reach Hugging Face: {message}',
    'hf.tokenInvalid': 'Invalid Hugging Face token (401). Check the token in Settings.',
    'hf.forbidden': 'Access denied (403). The model may be gated.',
    'hf.rateLimited': 'Hugging Face rate limit (429). Try again in a minute.',
    'hf.httpStatus': 'Hugging Face responded with {status}',

    // Local inventory
    'local.timeout': 'timed out',
    'local.unavailable': 'unavailable',
    'local.fetchUnavailable': 'fetch unavailable',
    'local.unexpectedFormat': 'unexpected format',
    'local.apiStopped': 'API stopped, models read from disk',

    // Scan
    'scan.connecting': 'Connecting to Hugging Face',
    'scan.search': 'Searching for “{query}”',
    'scan.readingCards': 'Reading model cards',
    'scan.backfill': 'Catching up {done} card(s) out of {total}',
    'scan.unreadCards': '{count} card(s) could not be read',
    'scan.author': 'Author {author}',
    'scan.updatingList': 'Updating the list',
    'scan.popular': 'Trending models ({task})',
    'scan.newItems': 'New models ({task})',
    'scan.tooMany': 'Too many new models: partial scan, watermark kept',
    'scan.checking': 'Checking {count} new model(s)',
    'scan.updatesTitle': '{count} update(s)',
    'scan.newTitleOne': '{count} new model',
    'scan.newTitleMany': '{count} new models',
    'scan.eventUpdated': 'Model updated',
    'scan.eventWatch': 'New model from a followed author',
    'scan.eventNew': 'New model',
  },
};

export function normalizeLocale(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return FALLBACK_LOCALE;
  if (raw.includes(',') || raw.includes(';')) return localeFromHeader(raw);
  return raw.startsWith('fr') ? 'fr' : FALLBACK_LOCALE;
}

/** Negotiates Accept-Language: first supported language by weight, otherwise English. */
export function localeFromHeader(header) {
  const raw = Array.isArray(header) ? header.join(',') : String(header || '');
  if (!raw.trim()) return FALLBACK_LOCALE;
  const prefs = raw
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      let q = 1;
      for (const param of params) {
        const match = /^\s*q=([0-9.]+)\s*$/i.exec(param);
        if (match) q = Number(match[1]);
      }
      return { tag: tag.trim().toLowerCase(), q: Number.isFinite(q) ? q : 0, index };
    })
    .filter((pref) => pref.tag && pref.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);

  for (const { tag } of prefs) {
    if (tag === '*') continue;
    const base = tag.split('-')[0];
    if (base === 'en') return 'en';
    if (base === 'fr') return 'fr';
  }
  return FALLBACK_LOCALE;
}

export function serverT(locale, key, vars = {}) {
  const lang = normalizeLocale(locale);
  const dict = messages[lang] || messages[FALLBACK_LOCALE];
  const template = dict[key] ?? messages[FALLBACK_LOCALE][key] ?? key;
  return String(template).replace(/\{(\w+)\}/g, (match, name) => (
    vars[name] === undefined || vars[name] === null ? match : String(vars[name])
  ));
}

export function localizedError(locale, key, vars = {}) {
  const error = new Error(serverT(locale, key, vars));
  error.messageKey = key;
  error.messageVars = vars;
  return error;
}

export function serverMessageKeys(locale = FALLBACK_LOCALE) {
  const lang = normalizeLocale(locale);
  return Object.keys(messages[lang] || messages[FALLBACK_LOCALE]);
}