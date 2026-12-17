export type PrCheckLink = {
  readonly name: string;
  readonly url: string;
  readonly state: string;
};

export type PrChecksRead =
  | { readonly status: 'green'; readonly prUrl: string }
  | {
      readonly status: 'rejected';
      readonly reason: string;
      readonly checkLinks: readonly PrCheckLink[];
    }
  | {
      readonly status: 'inaccessible';
      readonly reason: string;
      readonly checkLinks: readonly PrCheckLink[];
    };

export type PrChecksQuery =
  | { readonly kind: 'bound-url'; readonly url: string }
  | { readonly kind: 'contract-url'; readonly url: string }
  | { readonly kind: 'repo'; readonly owner: string; readonly repo: string };

export interface PrCompletionChecksPort {
  readonly acceptsContracts: boolean;
  readRequiredChecks(query: PrChecksQuery): Promise<PrChecksRead>;
}

export const PR_CHECKS_INACCESSIBLE_REASON = 'Pull request checks are inaccessible';

export const PR_CHECKS_UNAVAILABLE_REASON = 'Pull request completion checks are not available';

export function createUnavailablePrCompletionChecksPort(): PrCompletionChecksPort {
  return {
    acceptsContracts: false,
    async readRequiredChecks(_query: PrChecksQuery): Promise<PrChecksRead> {
      return {
        status: 'inaccessible',
        reason: PR_CHECKS_INACCESSIBLE_REASON,
        checkLinks: [],
      };
    },
  };
}
