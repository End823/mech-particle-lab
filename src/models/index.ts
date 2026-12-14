import { MechanicalModelDef } from '../types';
import { planetaryGearboxModel } from './planetaryGearbox';
import { inline4EngineModel } from './inline4Engine';
import { robotArm6AxisModel } from './robotArm6Axis';
import { heart3dModel } from './heart3d';

export const MECHANICAL_MODELS: MechanicalModelDef[] = [
  planetaryGearboxModel,
  inline4EngineModel,
  robotArm6AxisModel,
  heart3dModel,
];
