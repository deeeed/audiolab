import { automaticThreshold, resolveClustering } from '../utils/clustering';

const CAMPP_2_MIN = { minutes: 2, hasLengthRule: true };
const CAMPP_40_MIN = { minutes: 40, hasLengthRule: true };
const OTHER_MODEL = { minutes: 40, hasLengthRule: false };

describe('automaticThreshold', () => {
  it.each([
    [0.5, 0.7],
    [5, 0.7],
    [7.5, 0.81],
    [10, 0.92],
    [12.5, 0.95],
    [15, 0.98],
    [40, 0.98],
  ])('%d minutes gives %d', (minutes, threshold) => {
    expect(automaticThreshold(minutes)).toBeCloseTo(threshold, 10);
  });
});

describe('resolveClustering', () => {
  it('follows the audio length when nothing is given', () => {
    expect(resolveClustering({}, {}, CAMPP_2_MIN)).toEqual({ numClusters: -1, threshold: 0.7 });
    expect(resolveClustering({}, {}, CAMPP_40_MIN)).toEqual({ numClusters: -1, threshold: 0.98 });
  });

  it('keeps 0.5 for a model the length rule was not measured with', () => {
    expect(resolveClustering({}, {}, OTHER_MODEL)).toEqual({ numClusters: -1, threshold: 0.5 });
  });

  it('uses a threshold from the call as given, including 0.5 and 0', () => {
    for (const threshold of [0.5, 0, 0.9]) {
      expect(resolveClustering({ threshold: 0.8 }, { threshold }, CAMPP_40_MIN).threshold).toBe(threshold);
    }
  });

  it('uses the init threshold when the call has none', () => {
    expect(resolveClustering({ threshold: 0.5 }, { numClusters: -1 }, CAMPP_40_MIN).threshold).toBe(0.5);
  });

  it('uses the known speaker count from the call, then from init', () => {
    expect(resolveClustering({ numClusters: 3 }, { numClusters: 2 }, CAMPP_2_MIN).numClusters).toBe(2);
    expect(resolveClustering({ numClusters: 3 }, {}, CAMPP_2_MIN).numClusters).toBe(3);
    expect(resolveClustering({}, { numClusters: 0 }, CAMPP_2_MIN).numClusters).toBe(-1);
  });

  it('detects the count when the call passes -1, whatever init had', () => {
    expect(resolveClustering({ numClusters: 3 }, { numClusters: -1 }, CAMPP_2_MIN)).toEqual({
      numClusters: -1,
      threshold: 0.7,
    });
  });

  it('keeps the init count when the call has only a threshold', () => {
    expect(resolveClustering({ numClusters: 2 }, { threshold: 0.5 }, CAMPP_2_MIN)).toEqual({
      numClusters: 2,
      threshold: 0.5,
    });
  });

  it('detects the count with the threshold the call passes', () => {
    expect(
      resolveClustering({ numClusters: 3 }, { numClusters: -1, threshold: 0.5 }, CAMPP_2_MIN)
    ).toEqual({ numClusters: -1, threshold: 0.5 });
  });
});
