import { DaikinFactory } from './src/factory.js';

process.env.NODE_OPTIONS = '--openssl-legacy-provider';

const IP = '[IP_REMOVED]';
const KEY = '[KEY_REMOVED]';

async function main() {
  console.log('=== RESTORE ORIGINAL STATE ===');
  console.log(`Target Device: ${IP}`);
  console.log('');
  console.log('Restoring to:');
  console.log('  Mode: cool');
  console.log('  Target Temp: 22°C');
  console.log('  Fan Rate: auto');
  console.log('  Fan Direction: horizontal');
  console.log('');

  try {
    const device = await DaikinFactory(IP, { key: KEY });
    console.log(`Device type: ${device.constructor.name}`);
    
    await device.set({
      mode: 'cool',
      stemp: '22.0',
      f_rate: 'auto',
      f_dir: 'horizontal',
    });

    await device.updateStatus();

    console.log('\n--- Restored Status ---');
    console.log(`Power: ${device.values.get('pow')}`);
    console.log(`Mode: ${device.values.get('mode')} (cool)`);
    console.log(`Target Temp: ${device.targetTemperature}°C`);
    console.log(`Inside Temp: ${device.insideTemperature}°C`);
    console.log(`Outside Temp: ${device.outsideTemperature}°C`);
    console.log(`Fan Rate: ${device.values.get('f_rate')}`);
    console.log(`Fan Direction: ${device.values.get('f_dir')}`);

    if (device.values.get('pow') === '1') {
      console.log('\nOriginal state restored successfully!');
    } else {
      console.log('\n!!! Power is still off');
    }
  } catch (error) {
    console.error('Error:', error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

main();
