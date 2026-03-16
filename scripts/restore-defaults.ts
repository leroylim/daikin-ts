#!/usr/bin/env tsx

import { getDeviceFromArgs } from './cli.js';

process.env.NODE_OPTIONS = '--openssl-legacy-provider';

const DEFAULT_STATE = {
  mode: 'cool',
  stemp: '22.0',
  f_rate: 'auto',
  f_dir: 'horizontal',
};

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const device = await getDeviceFromArgs();

  console.log(`Device type: ${device.constructor.name}`);
  console.log(`Current power: ${device.values.get('pow')}`);

  if (device.values.get('pow') === '0') {
    console.log('\n!!! WARNING !!!');
    console.log('The device appears to be OFF. HTTP commands may not be able');
    console.log('to turn on a device that is completely powered off.');
    console.log('');
    console.log('Please try turning on the AC using the physical remote or');
    console.log('the power button on the unit, then run this script again.');
    console.log('');
    console.log('Attempting to set control values anyway...');
  }

  await device.set(DEFAULT_STATE);

  await sleep(2000);
  await device.updateStatus();

  console.log('\n--- Restored Status ---');
  console.log(`Power: ${device.values.get('pow')}`);
  console.log(`Mode: ${device.values.get('mode')}`);
  console.log(`Target Temp: ${device.targetTemperature}°C`);
  console.log(`Inside Temp: ${device.insideTemperature}°C`);
  console.log(`Outside Temp: ${device.outsideTemperature}°C`);
  console.log(`Fan Rate: ${device.values.get('f_rate')}`);
  console.log(`Fan Direction: ${device.values.get('f_dir')}`);

  if (device.values.get('pow') === '1') {
    console.log('\nOriginal state restored successfully!');
  } else {
    console.log('\n!!! Note: Power is still off. The device may need to be');
    console.log('turned on physically first before HTTP control works.');
  }
}

main().catch((error) => {
  console.error('Error:', error instanceof Error ? error.message : error);
  process.exit(1);
});
