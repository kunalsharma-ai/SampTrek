import { cleanSiteUrl, sampbidxSiteFromEventsUrl } from '../../src/integrations/sampbidx-link';

describe('SampBidx "New bid" address', () => {
  it('keeps a saved site address without the trailing slash', () => {
    expect(cleanSiteUrl(' https://sampbidx.sampledge.com/ ')).toBe('https://sampbidx.sampledge.com');
    expect(cleanSiteUrl('https://example.com/bidx/')).toBe('https://example.com/bidx');
  });
  it('drops empty or unusable addresses', () => {
    expect(cleanSiteUrl('')).toBeNull();
    expect(cleanSiteUrl(undefined)).toBeNull();
    expect(cleanSiteUrl('sampbidx.sampledge.com')).toBeNull();
    expect(cleanSiteUrl('javascript:alert(1)')).toBeNull();
  });
  it('reads the site from the SampBidx events URL', () => {
    expect(sampbidxSiteFromEventsUrl('https://sampbidx.sampledge.com/api/hooks/samptrek/acme')).toBe('https://sampbidx.sampledge.com');
    expect(sampbidxSiteFromEventsUrl('https://example.com/bidx/api/hooks/samptrek/acme')).toBe('https://example.com/bidx');
    expect(sampbidxSiteFromEventsUrl(null)).toBeNull();
    expect(sampbidxSiteFromEventsUrl('not a url')).toBeNull();
  });
});
