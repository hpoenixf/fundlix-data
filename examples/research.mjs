import {
  selectFundProfile,
  compareAnnualReturns,
  rankCsi300PE,
  compareIndexWeights
} from '@fundlix/data';
import {
  profile,
  sibling,
  knownBy,
  annual,
  overseas,
  valuation,
  weights
} from './research-inputs.mjs';

const shares = [profile, sibling].map(({ fund, currency }) =>
  selectFundProfile({ fund, currency, on: '2025-12-31', knownBy }, [profile, sibling])
);
console.log(
  JSON.stringify(
    {
      synthetic: true,
      shares,
      annual: compareAnnualReturns(annual),
      overseas: compareAnnualReturns(overseas),
      pe: rankCsi300PE(valuation),
      weights: compareIndexWeights(weights)
    },
    null,
    2
  )
);
