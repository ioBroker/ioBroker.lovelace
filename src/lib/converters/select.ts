import { Types } from '@iobroker/type-detector';
import Converter, { type ConverterParameters, type ioBrokerEntity } from './converter';
import { SelectEntity } from '../entities/selectEntity';

/** Converter for the `modeSelect` device type (type-detector 6.3): a choice between the modes of a device. */
export class SelectConverter extends Converter {
    /** @inheritdoc */
    static convertEntities(params: ConverterParameters): ioBrokerEntity[] {
        const { states } = params.controls;
        const setId = states.find(s => s.id && s.name === 'SET')?.id;
        if (!setId) {
            return [];
        }
        const getId = states.find(s => s.id && s.name === 'ACTUAL')?.id;
        return [new SelectEntity(params, { setId, getId, name: params.friendlyName })];
    }
}

Converter.converters[Types.modeSelect] = SelectConverter;
