"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WEIGHTS = void 0;
exports.extractDomain = extractDomain;
exports.computeBusinessScore = computeBusinessScore;
exports.scoringSignature = scoringSignature;
const FREE = new Set([
    'gmail.com',
    'yahoo.com',
    'outlook.com',
    'hotmail.com',
    'icloud.com',
    'aol.com',
    'proton.me',
    'protonmail.com',
    'zoho.com',
    'mail.com',
    'yandex.com',
    'live.com',
]);
function extractDomain(email) {
    if (!email)
        return null;
    const e = email.trim();
    const i = e.lastIndexOf('@');
    return i > 0 ? e.slice(i + 1).toLowerCase() : null;
}
function validUrl(u) {
    if (!u)
        return null;
    try {
        const s = u.startsWith('http') ? u : `https://${u}`;
        const url = new URL(s);
        return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
    }
    catch (_a) {
        return null;
    }
}
exports.WEIGHTS = {
    businessEmailAdded: 10,
    businessEmailVerified: 20,
    nonFreeDomain: 15,
    personalEmailAdded: 5,
    freeDomain: 10,
    personalEmailVerified: 20,
    phoneAdded: 10,
    anySocialLink: 5,
    perPlatform: 5, // up to +35
    websiteAdded: 10,
};
function computeBusinessScore(input) {
    var _a;
    const breakdown = {};
    let score = 0;
    const email = ((_a = input.email) !== null && _a !== void 0 ? _a : '').trim();
    const domain = extractDomain(email);
    const isFree = !!domain && FREE.has(domain);
    const emailVerified = !!input.emailVerified;
    // phone
    const phoneOk = !!(input.phone && input.phone.replace(/\D/g, '').length >= 7);
    if (phoneOk) {
        breakdown.phone_added = exports.WEIGHTS.phoneAdded;
        score += exports.WEIGHTS.phoneAdded;
    }
    // website
    const websiteOk = !!validUrl(input.website);
    if (websiteOk) {
        breakdown.website_added = exports.WEIGHTS.websiteAdded;
        score += exports.WEIGHTS.websiteAdded;
    }
    // socials
    const socials = Array.isArray(input.socials) ? input.socials : [];
    const validSocials = socials.filter((s) => !!validUrl(s === null || s === void 0 ? void 0 : s.url));
    if (validSocials.length > 0) {
        breakdown.any_social_link = exports.WEIGHTS.anySocialLink;
        score += exports.WEIGHTS.anySocialLink;
    }
    // Count unique platforms and cap at 7
    const uniquePlatforms = new Set(validSocials.map((s) => s.type));
    const perPlatformPts = Math.min(uniquePlatforms.size, 7) * exports.WEIGHTS.perPlatform;
    if (perPlatformPts) {
        breakdown.social_platforms = perPlatformPts;
        score += perPlatformPts;
    }
    // email tracks
    if (email) {
        if (isFree) {
            breakdown.personal_email_added = exports.WEIGHTS.personalEmailAdded;
            score += exports.WEIGHTS.personalEmailAdded;
            breakdown.free_domain = exports.WEIGHTS.freeDomain;
            score += exports.WEIGHTS.freeDomain;
            if (emailVerified) {
                breakdown.personal_email_verified = exports.WEIGHTS.personalEmailVerified;
                score += exports.WEIGHTS.personalEmailVerified;
            }
        }
        else {
            breakdown.business_email_added = exports.WEIGHTS.businessEmailAdded;
            score += exports.WEIGHTS.businessEmailAdded;
            breakdown.non_free_domain = exports.WEIGHTS.nonFreeDomain;
            score += exports.WEIGHTS.nonFreeDomain;
            if (emailVerified) {
                breakdown.business_email_verified = exports.WEIGHTS.businessEmailVerified;
                score += exports.WEIGHTS.businessEmailVerified;
            }
        }
    }
    // Clamp (weights can sum slightly over 100)
    score = Math.max(0, Math.min(105, score));
    let decision;
    if (score >= 66) {
        decision = { status: 'approved', reason: 'Score ≥ 66 — auto-approved' };
    }
    else if (score >= 56) {
        decision = { status: 'manual', reason: 'Score 56–65 — manual review' };
    }
    else {
        decision = { status: 'denied', reason: 'Score < 56 — insufficient proof' };
    }
    return { score, breakdown, decision };
}
/** Idempotency signature for loop guard */
function scoringSignature(input) {
    var _a;
    const socials = ((_a = input.socials) !== null && _a !== void 0 ? _a : [])
        .map((s) => `${s.type}:${(s.url || '').trim()}`)
        .sort();
    return JSON.stringify({
        email: (input.email || '').toLowerCase(),
        phone: !!(input.phone && input.phone.replace(/\D/g, '').length >= 7),
        website: !!validUrl(input.website),
        socials,
        emailVerified: !!input.emailVerified,
    });
}
//# sourceMappingURL=business-scoring.js.map