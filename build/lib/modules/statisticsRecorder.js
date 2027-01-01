"use strict";
const { getHistoryGated } = require("../historyGate");
function unitClassForDeviceClass(deviceClass) {
  switch (deviceClass) {
    case "energy":
    case "energy_storage":
      return "energy";
    case "power":
      return "power";
    case "gas":
    case "water":
    case "volume":
    case "volume_storage":
      return "volume";
    default:
      return null;
  }
}
function isSumStatistic(deviceClass) {
  const unitClass = unitClassForDeviceClass(deviceClass);
  return unitClass === "energy" || unitClass === "volume";
}
const SUM_STATISTIC_TYPES = ["change", "state", "sum"];
const MEAN_STATISTIC_TYPES = ["mean", "min", "max"];
const UNIT_FACTORS = {
  // base: Wh
  energy: {
    Wh: 1,
    kWh: 1e3,
    MWh: 1e6,
    GWh: 1e9,
    TWh: 1e12,
    mWh: 1e-3,
    J: 1 / 3600,
    kJ: 1e3 / 3600,
    MJ: 1e6 / 3600,
    GJ: 1e9 / 3600,
    cal: 4.184 / 3600,
    kcal: 4184 / 3600,
    Mcal: 4184e3 / 3600,
    Gcal: 4184e6 / 3600
  },
  // base: W
  power: { mW: 1e-3, W: 1, kW: 1e3, MW: 1e6, GW: 1e9, TW: 1e12 },
  // base: L
  volume: {
    mL: 1e-3,
    L: 1,
    "m\xB3": 1e3,
    "ft\xB3": 28.316846592,
    CCF: 2831.6846592,
    gal: 3.785411784,
    "fl. oz.": 0.0295735295625
  }
};
function conversionFactor(unitClass, from, to) {
  if (!unitClass || !from || !to || from === to) {
    return null;
  }
  const factors = UNIT_FACTORS[unitClass];
  const fromFactor = factors == null ? void 0 : factors[from];
  const toFactor = factors == null ? void 0 : factors[to];
  if (!fromFactor || !toFactor) {
    return null;
  }
  return fromFactor / toFactor;
}
class StatisticsRecorder {
  server;
  adapter;
  log;
  personModule;
  dataSingleton;
  getCostStatistic;
  getCurrency;
  /** What the object of the state behind an entity says, cached for a short time (a dashboard reload asks again). */
  stateInfos = /* @__PURE__ */ new Map();
  /**
   * Constructor
   *
   * @param options - options
   * @param options.server - server for sending responses to clients
   * @param options.adapter - ioBroker adapter instance
   * @param options.log - ioBroker logger
   * @param options.personModule - person module for user id resolution
   * @param options.dataSingleton - shared entity data singleton
   * @param options.getCostStatistic - describes a cost statistic of the energy dashboard
   * @param options.getCurrency - the currency of the ioBroker installation
   */
  constructor(options) {
    this.server = options.server;
    this.adapter = options.adapter;
    this.log = options.log;
    this.personModule = options.personModule;
    this.dataSingleton = options.dataSingleton;
    this.getCostStatistic = options.getCostStatistic || (() => void 0);
    this.getCurrency = options.getCurrency || (() => "EUR");
  }
  /**
   * Get history for entity.
   *
   * @param id - ioBroker state id to get history for
   * @param start - start timestamp in milliseconds
   * @param end - end timestamp in milliseconds
   * @param step - aggregation step size in milliseconds
   * @param aggregate - aggregation function (min, max, average, total, onchange)
   * @param user - ioBroker user id for access control
   */
  async getHistory(id, start, end, step, aggregate, user) {
    if (!this.adapter.config.history) {
      this.log.warn(`History instance is not selected in the settings`);
      return [];
    }
    if (!id) {
      return [];
    }
    const history = this.adapter.config.history;
    const fetchPage = async (pageStart, pageEnd) => {
      const count = Math.max(1, Math.ceil((pageEnd - pageStart) / step));
      const result = await getHistoryGated(this.adapter, history, {
        id,
        options: { start: pageStart, end: pageEnd, step, count, aggregate, user }
      });
      if (result == null ? void 0 : result.error) {
        const errText = typeof result.error === "string" ? result.error : JSON.stringify(result.error);
        this.log.error(`Error getting history for ${id}: ${errText}`);
      }
      return (result == null ? void 0 : result.result) || [];
    };
    const MAX_BUCKETS_PER_PAGE = 1e3;
    const totalBuckets = Math.max(1, Math.ceil((end - start) / step));
    if (totalBuckets <= MAX_BUCKETS_PER_PAGE) {
      return fetchPage(start, end);
    }
    const out = [];
    const pageSpan = MAX_BUCKETS_PER_PAGE * step;
    for (let pageStart = start; pageStart < end; pageStart += pageSpan) {
      out.push(...await fetchPage(pageStart, Math.min(end, pageStart + pageSpan)));
    }
    return out;
  }
  /**
   * Reads what the object of a state says about its statistics.
   *
   * @param id - ioBroker state id
   * @param fresh - read the object again instead of taking the cached answer
   * @returns the type of the state and whether the history instance logs it
   */
  async _stateInfo(id, fresh = false) {
    var _a, _b, _c, _d;
    const STATE_INFO_CACHE_MS = 6e4;
    let cached = this.stateInfos.get(id);
    if (fresh || !cached || Date.now() - cached.ts > STATE_INFO_CACHE_MS) {
      let type;
      let recorded;
      try {
        const obj = await this.adapter.getForeignObjectAsync(id);
        type = (_a = obj == null ? void 0 : obj.common) == null ? void 0 : _a.type;
        const history = this.adapter.config.history;
        recorded = !!history && ((_d = (_c = (_b = obj == null ? void 0 : obj.common) == null ? void 0 : _b.custom) == null ? void 0 : _c[history]) == null ? void 0 : _d.enabled) === true;
      } catch {
      }
      cached = { type, recorded, ts: Date.now() };
      this.stateInfos.set(id, cached);
    }
    return cached;
  }
  /**
   * Whether statistics (mean/min/max/...) can be built for a state. Only numeric states have them;
   * InfluxDB, for example, rejects a mean over boolean or string values. Like Home Assistant, an
   * entity without statistics is simply left out of the result.
   *
   * @param id - ioBroker state id
   * @returns false when the object says the state is not a number
   */
  async _hasStatistics(id) {
    const { type } = await this._stateInfo(id);
    return !type || type === "number";
  }
  /**
   * What is wrong with the statistics (Tools -> Statistics). A statistic is offered for every entity
   * with a unit, but it only has data when the history instance logs the state of the entity. That
   * is the one problem to tell here: Home Assistant's "this entity is not recorded".
   *
   * @returns the problems by statistic id, in the shape of recorder/validate_statistics
   */
  async _validateStatistics() {
    const issues = {};
    await Promise.all(
      this.dataSingleton.entities.map(async (entity) => {
        var _a, _b, _c, _d, _e;
        const entityId = entity.entity_id;
        const id = ((_b = (_a = entity.context) == null ? void 0 : _a.STATE) == null ? void 0 : _b.getId) || ((_d = (_c = entity.context) == null ? void 0 : _c.STATE) == null ? void 0 : _d.setId);
        if (!entityId || !id || !((_e = entity.attributes) == null ? void 0 : _e.unit_of_measurement)) {
          return;
        }
        const { type, recorded } = await this._stateInfo(id, true);
        if (recorded === false && (!type || type === "number")) {
          issues[entityId] = [{ type: "entity_not_recorded", data: { statistic_id: entityId } }];
        }
      })
    );
    return issues;
  }
  /**
   * Process message from the frontend.
   *
   * @param ws - websocket connection to the client
   * @param message - the message from the frontend
   */
  /**
   * The unit a price refers to.
   *
   * @param unitClass - unit class of the meter (energy or volume)
   * @param priceEntityId - entity holding the price, if the price is not a fixed one
   * @returns the unit, e.g. "kWh"; undefined when the meter is neither energy nor volume
   */
  _priceUnit(unitClass, priceEntityId) {
    var _a, _b, _c;
    const fallback = unitClass === "energy" ? "kWh" : unitClass === "volume" ? "m\xB3" : void 0;
    if (!unitClass || !priceEntityId) {
      return fallback;
    }
    const priceUnit = String(
      (_b = (_a = this.dataSingleton.entityId2Entity[priceEntityId]) == null ? void 0 : _a.attributes.unit_of_measurement) != null ? _b : ""
    ).split("/").pop();
    return priceUnit && ((_c = UNIT_FACTORS[unitClass]) == null ? void 0 : _c[priceUnit]) ? priceUnit : fallback;
  }
  /**
   * The values of a price entity over the requested range, oldest first.
   *
   * A price is rarely written often: a fixed tariff is logged once and never again, and plenty of
   * price states are not logged at all. In both cases the range holds no value, and the current
   * one is the only price there is - the one the user sees in the object and expects the costs to
   * be calculated with.
   *
   * @param priceEntityId - the entity holding the price
   * @param start - start of the requested range in milliseconds
   * @param end - end of the requested range in milliseconds
   * @param step - bucket size in milliseconds
   * @param user - ioBroker user id for access control
   * @returns the prices over time, undefined when there is no price at all
   */
  async _priceTimeline(priceEntityId, start, end, step, user) {
    const priceEntity = this.dataSingleton.entityId2Entity[priceEntityId];
    const priceId = (priceEntity == null ? void 0 : priceEntity.context.STATE.getId) || (priceEntity == null ? void 0 : priceEntity.context.STATE.setId) || "";
    if (!priceId) {
      this.log.warn(`Cannot calculate costs: the price entity ${priceEntityId} has no state to read.`);
      return void 0;
    }
    const series = await this.getHistory(priceId, start, end, step, "max", user);
    const prices = [];
    for (const point of series) {
      const value = Number(point == null ? void 0 : point.val);
      if ((point == null ? void 0 : point.val) != null && !isNaN(value)) {
        prices.push({ ts: point.ts, val: value });
      }
    }
    if (prices.length) {
      return prices.sort((a, b) => a.ts - b.ts);
    }
    const state = await this.adapter.getForeignStateAsync(priceId);
    const current = Number(state == null ? void 0 : state.val);
    if ((state == null ? void 0 : state.val) == null || isNaN(current)) {
      this.log.warn(
        `Cannot calculate costs: the price entity ${priceEntityId} has no value in the requested range and no current value either.`
      );
      return void 0;
    }
    this.log.debug(
      `${priceId} has no history in the requested range, calculating the costs with its current value ${current}.`
    );
    return [{ ts: 0, val: current }];
  }
  /**
   * Build the statistics of a cost that Home Assistant would record with a cost sensor: the energy
   * consumed in each bucket, multiplied by the price of that bucket.
   *
   * @param cost - what the cost follows and at which price
   * @param start - start of the requested range in milliseconds
   * @param end - end of the requested range in milliseconds
   * @param step - bucket size in milliseconds
   * @param user - ioBroker user id for access control
   * @param types - the fields the frontend asked for
   * @returns the buckets, empty when the energy meter has no history
   */
  async _costStatistics(cost, start, end, step, user, types) {
    var _a, _b, _c, _d;
    const source = this.dataSingleton.entityId2Entity[cost.sourceStatisticId];
    const sourceId = (source == null ? void 0 : source.context.STATE.getId) || (source == null ? void 0 : source.context.STATE.setId) || "";
    if (!sourceId) {
      this.log.warn(`Cannot calculate the costs of ${cost.sourceStatisticId}: the entity has no state to read.`);
      return [];
    }
    let prices;
    if (cost.priceEntityId) {
      prices = await this._priceTimeline(cost.priceEntityId, start, end, step, user);
      if (!prices) {
        return [];
      }
    }
    const unitClass = unitClassForDeviceClass(source.attributes.device_class);
    const priceUnit = this._priceUnit(unitClass, cost.priceEntityId);
    const factor = (_a = conversionFactor(unitClass, source.attributes.unit_of_measurement, priceUnit)) != null ? _a : 1;
    const series = await this.getHistory(sourceId, start - step, end, step, "max", user);
    const wantState = types == null ? void 0 : types.includes("state");
    const wantSum = types == null ? void 0 : types.includes("sum");
    const wantChange = types == null ? void 0 : types.includes("change");
    const buckets = [];
    let previous;
    let priceIndex = -1;
    let total = 0;
    for (let i = 0; i < series.length; i++) {
      const value = Number(series[i].val);
      if (series[i].val == null || isNaN(value)) {
        continue;
      }
      if (series[i].ts >= start && series[i].ts <= end) {
        const bucketEnd = Math.min((_c = (_b = series[i + 1]) == null ? void 0 : _b.ts) != null ? _c : end, end);
        if (prices) {
          while (priceIndex + 1 < prices.length && prices[priceIndex + 1].ts <= bucketEnd) {
            priceIndex++;
          }
        }
        const price = prices ? (_d = prices[Math.max(priceIndex, 0)]) == null ? void 0 : _d.val : cost.price;
        const bucket = { start: series[i].ts, end: bucketEnd };
        const consumed = previous !== void 0 && value >= previous ? value - previous : null;
        const change = consumed !== null && price !== void 0 ? consumed * factor * price : null;
        if (change !== null) {
          total += change;
        }
        if (wantChange) {
          bucket.change = change;
        }
        if (wantSum) {
          bucket.sum = total;
        }
        if (wantState) {
          bucket.state = total;
        }
        buckets.push(bucket);
      }
      previous = value;
    }
    return buckets;
  }
  async processMessage(ws, message) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const msgType = message.type;
    if (msgType == null ? void 0 : msgType.startsWith("recorder/")) {
      if (msgType === "recorder/info") {
        const result = {
          backlog: 0,
          db_in_default_location: true,
          max_backlog: 65e3,
          migration_in_progress: false,
          migration_is_live: false,
          recording: true,
          thread_running: true
        };
        this.server._sendResponse(ws, message.id, result);
        return true;
      } else if (msgType === "recorder/get_statistics_metadata") {
        const result = [];
        for (const entityId of message.statistic_ids) {
          if (this.getCostStatistic(entityId)) {
            const currency = this.getCurrency();
            result.push({
              statistic_id: entityId,
              display_unit_of_measurement: currency,
              has_mean: false,
              has_sum: true,
              name: null,
              source: "recorder",
              statistics_unit_of_measurement: currency,
              unit_class: null
            });
            continue;
          }
          const entity = this.dataSingleton.entityId2Entity[entityId];
          if (!entity) {
            this.log.warn(`Entity ${entityId} not found`);
            continue;
          }
          const stateId = entity.context.STATE.getId || entity.context.STATE.setId || "";
          if (stateId && !await this._hasStatistics(stateId)) {
            this.log.debug(`No statistics for ${entityId}: ${stateId} is not a number`);
            continue;
          }
          this.log.debug(`Getting metadata for ${entityId}`);
          const unitClass = unitClassForDeviceClass(entity.attributes.device_class);
          const isSum = isSumStatistic(entity.attributes.device_class);
          result.push({
            statistic_id: entityId,
            display_unit_of_measurement: entity.attributes.unit_of_measurement,
            has_mean: !isSum,
            has_sum: isSum,
            name: null,
            source: "recorder",
            statistics_unit_of_measurement: entity.attributes.unit_of_measurement,
            unit_class: unitClass
          });
        }
        this.server._sendResponse(ws, message.id, result);
        return true;
      } else if (msgType === "recorder/list_statistic_ids") {
        const filter = message.statistic_type;
        const result = [];
        for (const entity of this.dataSingleton.entities) {
          const unit = (_a = entity.attributes) == null ? void 0 : _a.unit_of_measurement;
          if (!unit) {
            continue;
          }
          const unitClass = unitClassForDeviceClass((_b = entity.attributes) == null ? void 0 : _b.device_class);
          const isSum = isSumStatistic((_c = entity.attributes) == null ? void 0 : _c.device_class);
          if (filter === "sum" && !isSum) {
            continue;
          }
          if (filter === "mean" && isSum) {
            continue;
          }
          result.push({
            statistic_id: entity.entity_id,
            display_unit_of_measurement: unit,
            has_sum: isSum,
            mean_type: isSum ? 0 : 1,
            // StatisticMeanType: NONE / ARITHMETIC
            name: null,
            source: "recorder",
            statistics_unit_of_measurement: unit,
            unit_class: unitClass
          });
        }
        this.server._sendResponse(ws, message.id, result);
        return true;
      } else if (msgType === "recorder/validate_statistics") {
        this.server._sendResponse(ws, message.id, await this._validateStatistics());
        return true;
      } else if (msgType === "recorder/statistics_during_period") {
        this.log.debug(`Getting statistics for period ${JSON.stringify(message)}`);
        const result = {};
        const wsWithAuth = ws;
        const user = this.personModule.getUserIDFromName((_d = wsWithAuth.__auth) == null ? void 0 : _d.username);
        const start = new Date(message.start_time).getTime();
        const requestedEnd = message.end_time ? new Date(message.end_time).getTime() : Date.now();
        const end = Math.min(requestedEnd, Date.now());
        let step;
        switch (message.period) {
          case "5minute":
            step = 3e5;
            break;
          case "hour":
            step = 36e5;
            break;
          case "day":
            step = 864e5;
            break;
          case "week":
            step = 6048e5;
            break;
          case "month":
            step = 2628e6;
            break;
          default:
            this.log.warn(`Unknown period ${String(message.period)}, default to hour`);
            step = 36e5;
            break;
        }
        const askedTypes = message.types;
        const requestedTypes = (askedTypes == null ? void 0 : askedTypes.length) ? askedTypes : void 0;
        for (const entityId of message.statistic_ids) {
          const cost = this.getCostStatistic(entityId);
          if (cost) {
            result[entityId] = await this._costStatistics(
              cost,
              start,
              end,
              step,
              user,
              requestedTypes != null ? requestedTypes : SUM_STATISTIC_TYPES
            );
            continue;
          }
          const entity = this.dataSingleton.entityId2Entity[entityId];
          if (!entity) {
            this.log.warn(`Entity ${entityId} not found`);
            continue;
          }
          const id = entity.context.STATE.getId || entity.context.STATE.setId || "";
          if (!id) {
            continue;
          }
          if (!await this._hasStatistics(id)) {
            this.log.debug(`No statistics for ${entityId}: ${id} is not a number`);
            continue;
          }
          const units = message.units;
          const unitClass = unitClassForDeviceClass(entity.attributes.device_class);
          const isSum = isSumStatistic(entity.attributes.device_class);
          const types = requestedTypes != null ? requestedTypes : isSum ? SUM_STATISTIC_TYPES : MEAN_STATISTIC_TYPES;
          const wantMean = types.includes("mean");
          const wantMin = types.includes("min");
          const wantMax = types.includes("max");
          const wantState = types.includes("state");
          const wantSum = types.includes("sum");
          const wantChange = types.includes("change");
          const factor = conversionFactor(
            unitClass,
            entity.attributes.unit_of_measurement,
            unitClass ? units == null ? void 0 : units[unitClass] : void 0
          );
          this.log.debug(`Getting statistics for ${entityId}`);
          const buckets = /* @__PURE__ */ new Map();
          const bucketAt = (bucketStart, bucketEnd) => {
            let bucket = buckets.get(bucketStart);
            if (!bucket) {
              bucket = { start: bucketStart, end: bucketEnd };
              buckets.set(bucketStart, bucket);
            }
            return bucket;
          };
          const meanLike = [
            [wantMean, "average", "mean"],
            [wantMin, "min", "min"],
            [wantMax, "max", "max"]
          ];
          for (const [wanted, iobAggregate, field] of meanLike) {
            if (!wanted) {
              continue;
            }
            const series = await this.getHistory(id, start, end, step, iobAggregate, user);
            for (let i = 0; i < series.length; i++) {
              if (series[i].val == null) {
                continue;
              }
              const value = Number(series[i].val);
              if (!isNaN(value) && series[i].ts <= end) {
                bucketAt(series[i].ts, Math.min((_f = (_e = series[i + 1]) == null ? void 0 : _e.ts) != null ? _f : end, end))[field] = value;
              }
            }
          }
          if (wantSum || wantState || wantChange) {
            const series = await this.getHistory(id, start - step, end, step, "max", user);
            let previous;
            for (let i = 0; i < series.length; i++) {
              if (series[i].val == null) {
                continue;
              }
              const value = Number(series[i].val);
              if (series[i].ts >= start && series[i].ts <= end && !isNaN(value)) {
                const bucket = bucketAt(series[i].ts, Math.min((_h = (_g = series[i + 1]) == null ? void 0 : _g.ts) != null ? _h : end, end));
                if (wantSum) {
                  bucket.sum = value;
                }
                if (wantState) {
                  bucket.state = value;
                }
                if (wantChange) {
                  bucket.change = previous !== void 0 && value >= previous ? value - previous : null;
                }
              }
              if (!isNaN(value)) {
                previous = value;
              }
            }
          }
          const values = [...buckets.values()].sort((a, b) => a.start - b.start);
          if (factor !== null) {
            this.log.debug(
              `Converting ${entityId} from ${entity.attributes.unit_of_measurement} to ${units == null ? void 0 : units[unitClass]}`
            );
            for (const bucket of values) {
              for (const field of ["mean", "min", "max", "state", "sum", "change"]) {
                const value = bucket[field];
                if (typeof value === "number") {
                  bucket[field] = value * factor;
                }
              }
            }
          }
          result[entityId] = values;
          if (result[entityId].length === 0) {
            this.log.info(
              `No history for statistic ${entityId} (state ${id}). The energy/statistics graphs stay empty - make sure a history/SQL/InfluxDB instance is selected in the adapter settings AND logging is enabled for that state.`
            );
          }
        }
        this.server._sendResponse(ws, message.id, result);
        return true;
      }
    }
    return void 0;
  }
}
module.exports = StatisticsRecorder;
//# sourceMappingURL=statisticsRecorder.js.map
