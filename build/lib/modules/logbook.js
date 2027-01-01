"use strict";
var import_node_crypto = require("node:crypto");
const WS_OPEN = 1;
const MAX_ACTION_CALLS = 500;
const SECRET_SERVICE_DATA = ["code"];
const entityDataSingleton = require("../../../lib/dataSingleton");
const { iobState2EntityState } = require("../converters/genericConverter");
const { getHistoryGated, boundHistoryCount } = require("../historyGate");
function adapterOfState(from) {
  if (!from) {
    return void 0;
  }
  return from.startsWith("system.adapter.") ? from.substring("system.adapter.".length) : from;
}
class LogbookModule {
  adapter;
  getUsedEntityIDs;
  resolveUser;
  /** the actions called since the adapter started, oldest first */
  actionCalls = [];
  /**
   * Create a new logbook module.
   *
   * @param options - options object with adapter and getUsedEntityIDs function
   * @param options.adapter - ioBroker adapter instance
   * @param options.getUsedEntityIDs - function returning all currently used HA entity ids
   * @param options.resolveUser - the id of the user a connection belongs to
   */
  constructor(options) {
    this.adapter = options.adapter;
    this.getUsedEntityIDs = options.getUsedEntityIDs;
    this.resolveUser = options.resolveUser;
  }
  /**
   * Note an action the frontend calls, for the "Action history" of the tools. It is not handled
   * here, so the answer is always false.
   *
   * @param ws - websocket connection the call came in on
   * @param data - the `call_service` message
   */
  processServiceCall(ws, data) {
    var _a;
    if (typeof data.domain !== "string" || typeof data.service !== "string") {
      return false;
    }
    let serviceData = {};
    try {
      serviceData = JSON.parse(
        JSON.stringify({ ...data.service_data, ...data.target })
      );
    } catch {
    }
    for (const key of SECRET_SERVICE_DATA) {
      if (key in serviceData) {
        serviceData[key] = "***";
      }
    }
    let user;
    try {
      user = (_a = this.resolveUser) == null ? void 0 : _a.call(this, ws);
    } catch {
    }
    this.actionCalls.push({
      when: Date.now() / 1e3,
      domain: data.domain,
      service: data.service,
      service_data: serviceData,
      context_id: (0, import_node_crypto.randomBytes)(16).toString("hex"),
      context_user_id: user != null ? user : null
    });
    if (this.actionCalls.length > MAX_ACTION_CALLS) {
      this.actionCalls.shift();
    }
    return false;
  }
  /**
   * Render an ioBroker state value to the HA logbook state string for an entity.
   *
   * @param entity - the entity the state belongs to
   * @param val - the ioBroker state value
   */
  renderState(entity, val) {
    return typeof entity.context.STATE.historyParser === "function" ? String(entity.context.STATE.historyParser(entity.context.STATE.getId || "", val)) : String(iobState2EntityState(entity, val));
  }
  /**
   * Send a logbook response to the frontend.
   *
   * @param ws - websocket client to send to
   * @param id - subscription message id
   * @param startTime - start timestamp in milliseconds
   * @param endTime - end timestamp in milliseconds
   * @param results - array of entity+state pairs to include in the response
   * @param partial - whether this is a partial response (more to follow)
   */
  sendLogbookResponse(ws, id, startTime, endTime, results = [], partial = false) {
    const message = {
      id: Number(id),
      type: "event",
      event: {
        events: []
      }
    };
    const event = message.event;
    if (startTime) {
      event.start_time = startTime / 1e3;
    }
    if (endTime) {
      event.end_time = endTime / 1e3;
    }
    if (partial) {
      event.partial = true;
    }
    const events = event.events;
    for (const result of results) {
      const entry = {
        when: result.state.ts / 1e3,
        state: this.renderState(result.entity, result.state.val),
        entity_id: result.entity.entity_id
      };
      const user = result.state.user;
      if (user) {
        entry.context_user_id = user;
      }
      const adapter = adapterOfState(result.state.from);
      if (adapter) {
        entry.context_name = adapter;
      }
      events.push(entry);
    }
    events.sort((a, b) => a.when - b.when);
    const lastStatePerEntity = {};
    event.events = events.filter((ev) => {
      const key = ev.entity_id;
      if (lastStatePerEntity[key] === ev.state) {
        return false;
      }
      lastStatePerEntity[key] = ev.state;
      return true;
    });
    ws.send(JSON.stringify(message));
  }
  /**
   * Process a message from the frontend.
   *
   * @param ws - websocket connection to the client
   * @param message - the message from the frontend
   */
  async processMessage(ws, message) {
    if (message.type === "logbook/event_stream") {
      try {
        ws.send(JSON.stringify({ id: Number(message.id), type: "result", success: true, result: null }));
        ws._subscribes.logbook = ws._subscribes.logbook || [];
        const startTime = new Date(message.start_time).getTime();
        const endTime = new Date(message.end_time).getTime();
        const entityIds = message.entity_ids || this.getUsedEntityIDs();
        this.adapter.log.debug(`Logbook subscription ${String(message.id)} for ${JSON.stringify(entityIds)}`);
        const queryEnd = Math.min(Date.now(), endTime);
        if (Number.isNaN(startTime) || Number.isNaN(queryEnd) || startTime >= queryEnd) {
          this.sendLogbookResponse(ws, message.id, startTime, endTime, [], true);
          this.adapter.setTimeout(
            () => this.sendLogbookResponse(ws, message.id, startTime, endTime, []),
            300
          );
          return true;
        }
        if (!this.adapter.config.history) {
          this.adapter.log.warn(`History instance is not selected in the settings -> logbook won't work`);
          this.sendLogbookResponse(ws, message.id, startTime, endTime, []);
          return true;
        }
        const idsToWatch = [];
        const promises = [];
        const results = [];
        const options = {
          start: startTime,
          end: queryEnd,
          count: boundHistoryCount(this.adapter.config.historyMaxCount),
          aggregate: "onchange",
          from: true,
          returnNewestEntries: true,
          ack: true,
          user: true
        };
        for (const entityId of entityIds) {
          const entity = entityDataSingleton.entityId2Entity[entityId];
          if (entity) {
            if (entity.context && entity.context.STATE) {
              const id = entity.context.STATE.getId || entity.context.STATE.setId;
              if (id) {
                idsToWatch.push({ iobStateId: id, entity });
                promises.push(
                  getHistoryGated(this.adapter, this.adapter.config.history, {
                    id,
                    options
                  }).then((stateResult) => {
                    for (const state of stateResult.result) {
                      if (state !== null) {
                        results.push({ entity, state });
                      }
                    }
                  })
                );
              }
            }
          } else {
            this.adapter.log.warn(`Unknown entity id ${entityId}`);
          }
        }
        await Promise.all(promises);
        for (const entry of idsToWatch) {
          let newest;
          for (const r of results) {
            if (r.entity.entity_id === entry.entity.entity_id && (!newest || r.state.ts > newest.ts)) {
              newest = r.state;
            }
          }
          if (newest) {
            entry.lastState = this.renderState(entry.entity, newest.val);
          }
        }
        this.sendLogbookResponse(ws, message.id, startTime, endTime, results, true);
        this.adapter.setTimeout(() => this.sendLogbookResponse(ws, message.id, startTime, endTime, []), 300);
        const logbookSubs = ws._subscribes.logbook;
        const subscription = logbookSubs.find((entry) => entry.id === Number(message.id));
        if (subscription) {
          subscription.idsToWatch = subscription.idsToWatch.concat(idsToWatch);
        } else {
          logbookSubs.push({
            id: Number(message.id),
            idsToWatch
          });
        }
      } catch (e) {
        this.adapter.log.error(`Could not create logbook answer: ${e.stack}`);
        this.sendLogbookResponse(ws, message.id, void 0, void 0, []);
      }
      return true;
    } else if (message.type === "logbook/get_action_calls") {
      const start = new Date(message.start_time).getTime() / 1e3;
      const end = new Date(message.end_time).getTime() / 1e3;
      const calls = this.actionCalls.filter((call) => !(call.when < start) && !(call.when > end));
      ws.send(JSON.stringify({ id: message.id, type: "result", success: true, result: calls }));
      return true;
    } else if (message.type === "trace/contexts") {
      ws.send(JSON.stringify({ id: message.id, type: "result", success: true, result: {} }));
      return true;
    }
    return false;
  }
  /**
   * Handle state changes. Check if they need to be added to the logbook.
   *
   * @param id - ioBroker state id that changed
   * @param state - the new state value
   * @param websocketServer - websocket server to iterate connected clients
   */
  onStateChange(id, state, websocketServer) {
    if (state) {
      if (websocketServer) {
        for (const client of websocketServer.clients) {
          if (client._subscribes.logbook && client.readyState === WS_OPEN) {
            for (const subscription of client._subscribes.logbook) {
              const idAndEntity = subscription.idsToWatch.find((entry) => id === entry.iobStateId);
              if (idAndEntity) {
                const rendered = this.renderState(idAndEntity.entity, state.val);
                if (idAndEntity.lastState === rendered) {
                  continue;
                }
                idAndEntity.lastState = rendered;
                this.sendLogbookResponse(client, subscription.id, void 0, void 0, [
                  { state, entity: idAndEntity.entity }
                ]);
              }
            }
          }
        }
      }
    }
  }
}
module.exports = LogbookModule;
//# sourceMappingURL=logbook.js.map
