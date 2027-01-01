const expect = require('chai').expect;
const WebSocket = require('ws');
const enums = require('../testData/enums.json');

const lovelacePort = 38091;
const lovelaceUpdateTimeout = 500;
exports.lovelacePort = lovelacePort;

/**
 * returns number of entities that are always added to entities array.
 *
 * @returns {number} number of entities that are always added to entities array.
 */
exports.getNumConstEntities = function () {
    //zone.home
    //alarm_control_panel.defaultAlarm
    //todo.shoppingList
    return 3;
};

/**
 * Async waits for delay t.
 *
 * @param {number} t time in milliseconds
 * @param {unknown} [val] value to return on timeout
 * @returns {Promise<void>} resolves after t milliseconds.
 */
exports.delay = function (t, val) {
    return new Promise(function (resolve) {
        setTimeout(function () {
            resolve(val);
        }, t);
    });
};

/**
 * Send a message to instance and return the response in a promise.
 * example: harness.sendTo('lovelace.0', 'browse', 'message', (resp) => {});
 *
 * @param harness {object} - instance of ioBroker harness
 * @param instance {string} - instance to send message to
 * @param command {string} - command to send
 * @param [message] {string} - message to send
 * @returns {Promise<unknown>} - resolves with response from instance.
 */
exports.sendToAsync = function (harness, instance, command, message) {
    return new Promise(resolve => {
        harness.sendTo(instance, command, message, resp => {
            resolve(resp);
        });
    });
};

/**
 * Insert objects into harness db
 *
 * @param harness {object} - instance of ioBroker harness
 * @param {Record<string, ioBroker.Object>} objects - objects to add.
 * @param {Array<string>} [idsWithEnums] ids to add to enums.
 * @param {boolean} [startingUp] prevent setting entitiesUpdated to false on startup
 * @returns {Promise<void>} - resolves after objects are added.
 */
exports.insertObjectsToDB = async function (harness, objects, idsWithEnums, startingUp) {
    //modify port here:
    if (startingUp) {
        const instanceObj = await harness.objects.getObjectAsync('system.adapter.lovelace.0');
        let needUpdate = false;
        if (instanceObj.native.updateTimeout !== lovelaceUpdateTimeout) {
            needUpdate = true;
        }
        instanceObj.native.updateTimeout = lovelaceUpdateTimeout;
        if (instanceObj.native.port !== lovelacePort) {
            instanceObj.native.port = lovelacePort;
            needUpdate = true;
        }
        if (needUpdate) {
            await harness.objects.setObjectAsync('system.adapter.lovelace.0', instanceObj);
            console.log(
                `Updated lovelace config port to ${lovelacePort} and update timeout to ${lovelaceUpdateTimeout}ms.`,
            );
        }
    }
    if (!startingUp) {
        await harness.states.setStateAsync('lovelace.0.info.entitiesUpdated', false);
    }
    if (!idsWithEnums) {
        idsWithEnums = [];
    }
    enums['enum.rooms.testroom'].common.members = idsWithEnums;
    enums['enum.functions.testfunc'].common.members = idsWithEnums;
    await harness.objects.setObjectAsync('enum.rooms.testroom', enums['enum.rooms.testroom']);
    await harness.objects.setObjectAsync('enum.functions.testfunc', enums['enum.functions.testfunc']);

    for (const id of Object.keys(objects)) {
        const obj = objects[id];
        await harness.objects.setObjectAsync(id, obj);
    }
    console.log('Added objects to db.');
};

/**
 * Waits until lovelace.0.info.entitiesUpdated is set to true by lovelace adapter.
 *
 * @param targetId {string} id to wait for
 * @param harness {object} - instance of ioBroker harness
 * @returns {Promise<void>} - resolves after state change.
 */
async function waitForStateChange(targetId, harness) {
    return new Promise(resolve => {
        function stateChangedListener(id, state) {
            if (id === targetId) {
                if (state.val === true) {
                    console.log('Entities updated! -> resolve');
                    harness.removeListener('stateChange', stateChangedListener);
                    resolve();
                } else {
                    console.log(`Ignore change for ${id} with state ${state?.val}`);
                }
            } else {
                console.log(`Ignore change for ${id} with state ${state?.val}`);
            }
        }
        harness.on('stateChange', stateChangedListener);
    });
}

/**
 * Waits until lovelace.0.info.entitiesUpdated is set to true by lovelace.
 *
 * @param harness {object} - instance of ioBroker harness
 * @param {Array<ioBroker.Object>} objects to add.
 * @returns {Promise<Array<object>>} - resolves with entities.
 */
exports.waitForEntitiesUpdate = async function (harness, objects) {
    console.log('Adding new Objects - reset entities updated flag.');
    await harness.states.setStateAsync('lovelace.0.info.entitiesUpdated', false);

    const promise = waitForStateChange('lovelace.0.info.entitiesUpdated', harness);
    for (const obj of objects) {
        await harness.objects.setObjectAsync(obj._id, obj);
    }
    console.log('Updated objects, now wait for lovelace to process them.');
    await promise;
    const entities = await exports.sendToAsync(harness, 'lovelace.0', 'browse', 'message');
    console.log('Lovelace created new entities. Testing can continue.');
    console.dir(entities, { depth: null });
    return entities;
};

/**
 * Start adapter and wait for entities to be created.
 *
 * @param harness {object} - instance of ioBroker harness
 * @param objects {Array<ioBroker.Object>} - objects to add to db before adapter start.
 * @param deviceIds {Array<string>} - ids to add to enums, i.e. type-detector created devices.
 * @param initialStates {Array<{id: string, val: any}>} - initial states to set before start.
 * @returns {Promise<Array<{object}>>} - resolves with entities.
 */
exports.startAndGetEntities = async function (harness, objects, deviceIds, initialStates) {
    await exports.insertObjectsToDB(harness, objects, deviceIds, true);

    const alreadySet = {};
    if (initialStates && initialStates.length) {
        const promises = [];
        for (const keyValue of initialStates) {
            expect(alreadySet[keyValue.id]).to.be.undefined;
            promises.push(harness.states.setStateAsync(keyValue.id, keyValue.val));
            alreadySet[keyValue] = true;
        }
        await Promise.all(promises);
        console.log('Updated states.');
    }
    // Start the adapter and wait until it has started
    /*harness.addListener('stateChange', (id, state) => {
        console.log(id, 'changed to', state);
    });
    await harness.enableSendTo();*/
    const promises = [harness.startAdapterAndWait(), waitForStateChange('lovelace.0.info.readyForClients', harness)];
    await Promise.all(promises);
    console.log('Lovelace started and ready for action.');
    const entities = await exports.sendToAsync(harness, 'lovelace.0', 'browse');
    console.log('got entities after first start, add them to configuration.');
    await exports.addEntitiesToConfiguration(harness, entities);
    console.log('Startup done.');
    return entities;
};

/**
 * Expects one entity
 *
 * @param {object} entity - entity to check
 * @param {string} entityType (for example light or sensor)
 * @param {string} ioBrokerDeviceId expected id of context.id
 * @param {string} [name] expected friendly name
 * @param {Record<string,string>} [values] additional values, for example getId/setId of context.STATE.
 */
exports.expectEntity = function (entity, entityType, ioBrokerDeviceId, name, values) {
    expect(entity).to.be.ok;
    expect(entity).to.have.property('attributes');
    if (name) {
        expect(entity).to.have.nested.property('attributes.friendly_name', name);
    }
    expect(entity).to.have.nested.property('context.STATE');
    // ioBrokerDeviceId is either the device root (main entity) or the state id (indicator).
    // context.id holds the state id when STATE.getId is set, otherwise the device root.
    expect(entity.context.id === ioBrokerDeviceId || entity.context.deviceId === ioBrokerDeviceId).to.be.true;
    expect(entity).to.have.nested.property('context.type', entityType);
    if (values && values.getId) {
        expect(entity).to.have.nested.property('context.STATE.getId', values.getId);
    }
    if (values && values.setId) {
        expect(entity).to.have.nested.property('context.STATE.setId', values.setId);
    }
    expect(entity).to.have.property('entity_id');
    expect(entity.entity_id.startsWith(`${entityType}.`)).to.be.true;
};

const INDICATOR_IOB_TYPES = /^(LOWBAT|UNREACH|OFFLINE|CONNECTED|ERROR|MAINTAIN|WORKING)$/;

/**
 * Find the main (non-indicator) entity for a given ioBroker device id.
 * Indicator entities (battery / connectivity / error / maintenance / working) share
 * the same context.deviceId as the main entity; filter them out by their iobType.
 *
 * @param {Array<object>} entities - entity list from the adapter
 * @param {string} deviceId - ioBroker device root id
 */
exports.findMain = function (entities, deviceId) {
    return entities.find(e => e.context.deviceId === deviceId && !INDICATOR_IOB_TYPES.test(e.context.iobType));
};

/**
 * Adds entity to configuration, which should make adapter subscribe to state changes
 *
 * @param harness {object} - instance of ioBroker harness
 * @param {Array<Entity>} entities entities to add to lovelace configuration, so they are subscribed.
 */
exports.addEntitiesToConfiguration = async function (harness, entities) {
    console.log('Updating UI config');
    const configObj = await harness.objects.getObjectAsync('lovelace.0.configuration');
    let currentConfig = configObj.native;
    if (!currentConfig.views) {
        currentConfig = JSON.parse(JSON.stringify(require('../../lib/defaultConfig.json')));
        configObj.native = currentConfig;
    }
    for (const entity of entities) {
        //should look like lib\defaultConfig.json -> i.e. just fill views[0].cards
        currentConfig.views[0].cards.push({
            //just add entity card
            type: 'entity',
            entity: entity.entity_id,
        });
    }
    const promise = waitForStateChange('lovelace.0.info.configUpdateProcessed', harness);
    await harness.objects.setObjectAsync('lovelace.0.configuration', configObj);
    await promise;
    console.log('Updated lovelace UI config.');
};

let currentClient;
let id = 0;
let subscribeId = 0;
/**
 * Close current websocket connection to lovelace.
 */
exports.clearClient = function () {
    currentClient && currentClient.close();
    currentClient = undefined;
};

/**
 * Setup websocket connection to lovelace, subscribe to state changes.
 *
 * @returns {Promise<unknown>} - resolves with id of subscription.
 */
async function setupClient() {
    if (!currentClient) {
        console.log('Setting up websocket client for UI input emulation.');
        currentClient = new WebSocket(`ws://localhost:${lovelacePort}`);
        let fired = false;
        const promise = new Promise(resolve => {
            function subscribeListener(message) {
                let messages = JSON.parse(message.toString('utf8'));
                if (!messages.length) {
                    messages = [messages];
                }
                console.log(messages);
                for (const m of messages) {
                    console.log(`UI message ${m.id} received: `, JSON.stringify(m, null, 2));
                    if (!fired && m.id === subscribeId && m.type === 'result') {
                        console.log('Successfully subscribed to entity changes (includes state).');
                        //currentClient.removeEventListener('message', subscribeListener);
                        resolve(subscribeId);
                        fired = true;
                    }
                }
            }

            currentClient.on('message', subscribeListener);
            currentClient.on('open', () => {
                console.log('Websocket connection open');
                id += 1;
                currentClient.send(JSON.stringify({ id: id, type: 'auth', access_token: 'no_token' }));
                id += 1;
                subscribeId = id;
                currentClient.send(JSON.stringify({ id: id, type: 'subscribe_entities' }));
            });
        });
        currentClient.on('close', () => {
            currentClient = undefined;
            console.log('UI client closed.');
        });
        currentClient.on('error', () => {
            currentClient = undefined;
            console.log('UI client error.');
        });
        return promise;
    } else {
        console.log('reusing websocket connection.');
        return subscribeId;
    }
}

/**
 * Open a connection the way the frontend does.
 *
 * @returns {Promise<WebSocket>} the connection, logged in
 */
exports.connect = function () {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://localhost:${lovelacePort}`);
        ws.on('error', reject);
        ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', access_token: 'no_token' })));
        ws.on('message', function onAuth(data) {
            if (JSON.parse(data.toString('utf8')).type === 'auth_ok') {
                ws.off('message', onAuth);
                resolve(ws);
            }
        });
    });
};

/**
 * Send a request and collect what comes back for it.
 *
 * @param {WebSocket} ws the connection
 * @param {object} message the request, with its id
 * @param {(message: object) => boolean} isLast tells the message that completes the answer
 * @param {(message: object) => void} [onMessage] is told every message as it arrives
 * @returns {Promise<object[]>} all messages with the id of the request
 */
exports.request = function (ws, message, isLast, onMessage) {
    return new Promise((resolve, reject) => {
        const received = [];
        const timer = setTimeout(() => reject(new Error(`No answer to ${message.type}`)), 20000);
        ws.on('message', function onData(data, isBinary) {
            if (isBinary) {
                return;
            }
            const parsed = JSON.parse(data.toString('utf8'));
            for (const m of Array.isArray(parsed) ? parsed : [parsed]) {
                if (m.id !== message.id) {
                    continue;
                }
                received.push(m);
                onMessage?.(m);
                if (isLast(m)) {
                    clearTimeout(timer);
                    ws.off('message', onData);
                    resolve(received);
                }
            }
        });
        ws.send(JSON.stringify(message));
    });
};

/**
 * initiate websocket connection to lovelace, subscribe to state changes, then change state in iobroker and validate reaction from lovelace
 *
 * @param harness {object} - instance of ioBroker harness
 * @param {string} entity_id id of entity that should be watched for changes.
 * @param {() => Promise<void>} changeState function that changes iobroker state -> must return promise / be async!
 * @param {(entity: object) => void} validator function that validates changed state, will get complete new entity.
 * @returns {Promise<unknown>} - resolves after state change.
 */
exports.validateStateChange = async function (harness, entity_id, changeState, validator) {
    let fired = false;
    console.log(`Change state in iob and see that ${entity_id} changes.`);

    const subscribeId = await setupClient(); //now a no-op.
    let iobChangeDone = false;
    const resultPromise = new Promise(resolve => {
        function eventListener(message) {
            if (fired) {
                currentClient.removeEventListener('message', eventListener);
                return;
            }
            if (!iobChangeDone) {
                console.log('iob state not yet changed...?');
                console.dir(JSON.parse(message.toString('utf8')), { depth: null });
                //sadly not very reliable?? :-(
                //return;
            }
            const m = JSON.parse(message.toString('utf8'));
            console.log(`Received message with id ${m.id}, subscrideId is ${subscribeId}`);
            if (m.id !== subscribeId) {
                return;
            }
            if (m.type === 'event' && m.event.event_type === 'subscribe_entities') {
                const data = m.event.a;
                if (data[entity_id]) {
                    fired = true;
                    console.log('Got message from adapter to UI:');
                    const newState = data[entity_id];
                    console.dir(newState, { depth: null });
                    //convert short entity to old entity:
                    newState.state = newState.state || newState.s;
                    newState.attributes = newState.attributes || newState.a;
                    newState.last_changed = newState.last_changed || newState.lc;
                    newState.last_updated = newState.last_updated || newState.lu;
                    validator(newState); //pass new entity to validator.
                    currentClient.removeEventListener('message', eventListener);
                    resolve();
                }
            }
        }
        currentClient.on('message', eventListener);
        console.log('added message listener.');
    });
    await changeState();
    iobChangeDone = true;
    console.log('iob state changed.');
    await resultPromise;
    return resultPromise;
};

/**
 * Send a service call to adapter, emulating UI interaction
 *
 * @param harness {object} - instance of ioBroker harness
 * @param entity {object} - entity to emulate service call for.
 * @param {(message: object) => void} prepareMessageFunc - prepare message (will receive message object) -> fill in domain, service, and service_data.
 * @param {string} [ioBrokerId] - set of ids of state to check for changes.
 * @param validator {(state: ioBroker.State|null) => void} - function that validates changed state, will get complete new entity.
 * @returns {Promise<ioBroker.State|null>} - resolves after state change.
 */
exports.validateUIInput = async function (harness, entity, prepareMessageFunc, ioBrokerId, validator) {
    if (ioBrokerId) {
        await exports.validateMultiUIInput(harness, entity, prepareMessageFunc, [ioBrokerId], states => {
            if (validator) {
                validator(states[ioBrokerId]);
            }
        });
    } else {
        await exports.validateMultiUIInput(harness, entity, prepareMessageFunc);
    }
};

/**
 * Send a service call to adapter, emulating UI interaction
 *
 * @param harness {object} - instance of ioBroker harness
 * @param entity {object} - entity to emulate service call for.
 * @param {(message: object) => void} prepareMessageFunc - prepare message (will receive message object) -> fill in domain, service, and service_data.
 * @param {Array<string>} [ioBrokerIds] - set of ids of state to check for changes.
 * @param validator {(state: ioBroker.State|null) => void} - function that validates changed state, will get complete new entity.
 * @returns {Promise<ioBroker.State|null>} - resolves after state change.
 */
exports.validateMultiUIInput = async function (harness, entity, prepareMessageFunc, ioBrokerIds, validator) {
    if (!currentClient) {
        await setupClient();
    }

    console.log(`Emulate UI input for ${entity.entity_id} and see if iob states change.`);
    await new Promise(resolve => {
        function receiver(message) {
            const m = JSON.parse(message.toString('utf8'));
            if (m.id === service_call_id) {
                currentClient.removeEventListener('message', receiver);
                console.log('Got response from adapter to UI message.');
                resolve();
            }
        }

        const results = {};
        function stateChanged(id, state) {
            console.log(id, 'changed to', state ? state.val : 'null');
            if (state.from !== 'system.adapter.lovelace.0') {
                console.log('State change not from lovelace -> ignore.', state);
                return;
            }
            if (ioBrokerIds.includes(id)) {
                results[id] = state;
                const foundIndex = ioBrokerIds.indexOf(id);
                ioBrokerIds.splice(foundIndex, 1);
            }
            if (ioBrokerIds.length === 0) {
                //all received.
                harness.removeListener('stateChange', stateChanged);
                console.log('All iob states changed after UI input. Done.');
                if (validator) {
                    validator(results);
                }
                resolve();
            }
        }

        id += 1;
        const service_call_id = id;
        if (ioBrokerIds && ioBrokerIds.length) {
            console.log('Subscribed to iob stateChange');
            harness.on('stateChange', stateChanged);
        } else {
            console.log('Subscribed to lovelace stateChange');
            currentClient.on('message', receiver);
        }
        const message = { id, type: 'call_service' };
        prepareMessageFunc(message);
        message.service_data.entity_id = entity.entity_id;
        //no one waits for this callback... can this cause issues? *Should* not, because listeners can not resolve before this is sent, right?
        currentClient.send(JSON.stringify(message), err => {
            if (err) {
                console.log('Error sending: ', err);
            }
            console.log('Did send emulated UI message');
        });
    });
};

/**
 * Load objects from JSON files and merge them in one big objects cache.
 *
 * @param {Array<string>} jsonFiles - files to load
 * @returns {Record<string, ioBroker.Object>} - ioBroker objects read.
 */
exports.loadMultipleObjects = function (jsonFiles) {
    const objects = {};
    for (const jsonFile of jsonFiles) {
        const newObjects = JSON.parse(JSON.stringify(require(jsonFile)));
        for (const [key, value] of Object.entries(newObjects)) {
            objects[key] = value;
        }
    }
    return objects;
};
