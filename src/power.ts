import type { Appliance } from './appliance.js';
import {
  ATTR_TOTAL,
  ATTR_COOL,
  ATTR_HEAT,
  TIME_TODAY,
  TIME_YESTERDAY,
  TIME_LAST_7_DAYS,
  TIME_THIS_YEAR,
  TIME_LAST_YEAR,
} from './types.js';

const ENERGY_CONSUMPTION_MAX_HISTORY_MS = 6 * 60 * 60 * 1000;

interface EnergyConsumptionParserConfig {
  dimension: string;
  reducer: (values: number[]) => number;
  divider: number;
}

interface EnergyConsumptionState {
  datetime: Date;
  firstState: boolean;
  today: number | null;
  yesterday: number | null;
}

export class DaikinPowerMixin {
  protected _energyConsumptionHistory: Map<
    string,
    EnergyConsumptionState[]
  > = new Map();
  protected values: Map<string, string>;

  protected ENERGY_CONSUMPTION_PARSERS: Record<
    string,
    EnergyConsumptionParserConfig
  > = {
    [`${ATTR_TOTAL}_${TIME_TODAY}`]: {
      dimension: 'datas',
      reducer: (values) => values[values.length - 1],
      divider: 1000,
    },
    [`${ATTR_COOL}_${TIME_TODAY}`]: {
      dimension: 'curr_day_cool',
      reducer: (values) => values.reduce((a, b) => a + b, 0),
      divider: 10,
    },
    [`${ATTR_HEAT}_${TIME_TODAY}`]: {
      dimension: 'curr_day_heat',
      reducer: (values) => values.reduce((a, b) => a + b, 0),
      divider: 10,
    },
    [`${ATTR_TOTAL}_${TIME_YESTERDAY}`]: {
      dimension: 'datas',
      reducer: (values) => values[values.length - 2],
      divider: 1000,
    },
    [`${ATTR_COOL}_${TIME_YESTERDAY}`]: {
      dimension: 'prev_1day_cool',
      reducer: (values) => values.reduce((a, b) => a + b, 0),
      divider: 10,
    },
    [`${ATTR_HEAT}_${TIME_YESTERDAY}`]: {
      dimension: 'prev_1day_heat',
      reducer: (values) => values.reduce((a, b) => a + b, 0),
      divider: 10,
    },
    [`${ATTR_TOTAL}_${TIME_LAST_7_DAYS}`]: {
      dimension: 'datas',
      reducer: (values) => values.reduce((a, b) => a + b, 0),
      divider: 1000,
    },
    [`${ATTR_TOTAL}_${TIME_THIS_YEAR}`]: {
      dimension: 'this_year',
      reducer: (values) => values.reduce((a, b) => a + b, 0),
      divider: 1,
    },
    [`${ATTR_TOTAL}_${TIME_LAST_YEAR}`]: {
      dimension: 'previous_year',
      reducer: (values) => values.reduce((a, b) => a + b, 0),
      divider: 1,
    },
  };

  get supportEnergyConsumption(): boolean {
    const thisYear = this.energyConsumption(ATTR_TOTAL, TIME_THIS_YEAR, false);
    const lastYear = this.energyConsumption(ATTR_TOTAL, TIME_LAST_YEAR, false);
    const last7Days = this.energyConsumption(ATTR_TOTAL, TIME_LAST_7_DAYS, false);

    return (
      ((thisYear ?? 0) + (lastYear ?? 0) + (last7Days ?? 0)) > 0
    );
  }

  protected registerEnergyConsumptionHistory(): void {
    if (!this.supportEnergyConsumption) {
      return;
    }

    for (const mode of [ATTR_TOTAL, ATTR_COOL, ATTR_HEAT]) {
      const today = this.energyConsumption(mode, TIME_TODAY, false);
      const yesterday = this.energyConsumption(mode, TIME_YESTERDAY, false);

      if (today === null) {
        continue;
      }

      const history = this._energyConsumptionHistory.get(mode) || [];
      const firstState = history.length === 0;

      const newState: EnergyConsumptionState = {
        datetime: new Date(),
        firstState,
        today,
        yesterday,
      };

      if (!firstState) {
        const oldState = history[0];
        if (
          newState.today === oldState.today &&
          newState.yesterday === oldState.yesterday
        ) {
          continue;
        }
      }

      history.unshift(newState);

      let cutoffIdx = history.length;
      for (let i = 1; i < history.length; i++) {
        if (
          history[i].datetime.getTime() <
          new Date().getTime() - ENERGY_CONSUMPTION_MAX_HISTORY_MS
        ) {
          cutoffIdx = i + 1;
        } else {
          break;
        }
      }

      this._energyConsumptionHistory.set(mode, history.slice(0, cutoffIdx));
    }
  }

  energyConsumption(
    mode: string,
    time: string,
    invalidate = true,
  ): number | null {
    const key = `${mode}_${time}`;
    const parser = this.ENERGY_CONSUMPTION_PARSERS[key];
    if (!parser) {
      throw new Error(`Unsupported mode ${mode} on ${time}.`);
    }

    const valueStr = this.values.get(parser.dimension);
    if (valueStr === undefined) {
      return null;
    }

    try {
      const values = valueStr.split('/').map((x) => parseInt(x, 10));
      const value = parser.reducer(values);
      return value / parser.divider;
    } catch {
      return null;
    }
  }

  protected computeDiffEnergy(
    mode: string,
    curr: EnergyConsumptionState,
    prev: EnergyConsumptionState,
  ): number | null {
    if (curr.today > prev.today) {
      return curr.today - prev.today;
    }

    if (curr.yesterday === null) {
      console.error(
        `Decreasing today state and missing yesterday state caused an impossible energy consumption measure of ${mode}`,
      );
      return null;
    }

    if (curr.yesterday >= prev.today) {
      return curr.yesterday - prev.today + curr.today;
    }

    console.error(`Impossible energy consumption measure of ${mode}`);
    return null;
  }

  currentPowerConsumption(
    mode = ATTR_TOTAL,
    expDiffTimeValueMs?: number,
    expDiffTimeMarginFactor?: number | number,
    minPower = 0.1,
  ): number {
    const expDiffTimeDefaultMs = 5 * 60 * 1000;

    if (expDiffTimeValueMs === undefined && expDiffTimeMarginFactor === undefined) {
      expDiffTimeMarginFactor = expDiffTimeDefaultMs;
    }

    const history = this._energyConsumptionHistory.get(mode);
    if (!history || history.length === 0) {
      return 0;
    }

    const now = new Date();
    let energyToLog = 0;
    let expDiffTimeMs: number | null = null;
    let estPower = 0;

    for (let i = 0; i < history.length - 1; i++) {
      const prev = history[i];
      const curr = history[i + 1];

      const diffTimeMs = curr.datetime.getTime() - prev.datetime.getTime();
      const diffEnergy = this.computeDiffEnergy(mode, curr, prev);

      if (expDiffTimeMs !== null && estPower > 0) {
        energyToLog -=
          Math.max(estPower, minPower) *
          (Math.min(expDiffTimeMs, diffTimeMs) / 3600000);
      }

      if (expDiffTimeValueMs === undefined) {
        if (!prev.firstState) {
          expDiffTimeMs = diffTimeMs;
        }
      } else {
        expDiffTimeMs = expDiffTimeValueMs;
      }

      if (diffEnergy !== null) {
        energyToLog += diffEnergy;
      }

      if (expDiffTimeMs !== null) {
        estPower = energyToLog / (expDiffTimeMs / 3600000);
        estPower = Math.max(estPower, 0);
      }

      if (typeof expDiffTimeMarginFactor === 'number') {
        expDiffTimeMs = (expDiffTimeMs ?? 0) * (1 + expDiffTimeMarginFactor);
      } else if (typeof expDiffTimeMarginFactor === 'object') {
        expDiffTimeMs =
          (expDiffTimeMs ?? 0) + (expDiffTimeMarginFactor as number);
      }

      if (minPower !== null && estPower > 0) {
        estPower = Math.max(estPower, minPower);
      }
    }

    const lastEntry = history[history.length - 1];
    if (
      expDiffTimeMs !== null &&
      now.getTime() > lastEntry.datetime.getTime() + expDiffTimeMs
    ) {
      estPower = 0;
    }

    if (minPower !== null && estPower > 0) {
      estPower = Math.max(estPower, minPower);
    }

    return estPower;
  }
}
