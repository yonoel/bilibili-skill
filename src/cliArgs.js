export function parseArgs(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === '--help' || item === '-h') {
      parsed.help = true;
    } else if (item === '--out' || item === '-o') {
      parsed.outDir = readOptionValue(argv, ++index, item);
    } else if (item === '--cookie') {
      parsed.cookie = readOptionValue(argv, ++index, item);
    } else if (item === '--cookie-file') {
      parsed.cookieFile = readOptionValue(argv, ++index, item);
    } else if (item === '--asr') {
      parsed.asr = true;
    } else if (item === '--no-asr') {
      parsed.asr = false;
    } else if (item === '--asr-app-key') {
      parsed.asrAppKey = readOptionValue(argv, ++index, item);
    } else if (item === '--asr-access-key') {
      parsed.asrAccessKey = readOptionValue(argv, ++index, item);
    } else if (item === '--asr-api-key') {
      parsed.asrApiKey = readOptionValue(argv, ++index, item);
    } else if (item === '--asr-audio-url') {
      parsed.asrAudioUrl = readOptionValue(argv, ++index, item);
    } else if (item === '--asr-audio-file') {
      parsed.asrAudioFile = readOptionValue(argv, ++index, item);
    } else if (item === '--asr-mode') {
      parsed.asrMode = readOneOf(argv, ++index, item, ['standard', 'flash']);
    } else if (item === '--asr-content-type') {
      parsed.asrContentType = readOneOf(argv, ++index, item, ['narration', 'interview']);
    } else if (item === '--asr-speakers') {
      parsed.asrSpeakers = readOneOf(argv, ++index, item, ['single', 'multiple']);
    } else if (item === '--asr-resource-id') {
      parsed.asrResourceId = readOptionValue(argv, ++index, item);
    } else if (item === '--asr-endpoint') {
      parsed.asrEndpoint = readOptionValue(argv, ++index, item);
    } else if (item === '--asr-max-attempts') {
      parsed.asrMaxAttempts = readPositiveInteger(argv, ++index, item);
    } else if (item === '--asr-poll-interval-ms') {
      parsed.asrPollIntervalMs = readNonNegativeInteger(argv, ++index, item);
    } else if (item === '--comment') {
      parsed.comments ||= [];
      parsed.comments.push(readOptionValue(argv, ++index, item));
    } else if (!parsed.url) {
      parsed.url = item;
    } else {
      throw new Error(`unknown argument: ${item}`);
    }
  }
  return parsed;
}

function readOptionValue(argv, index, option) {
  const value = argv[index];
  if (!value || value.startsWith('--')) {
    throw new Error(`missing value for ${option}`);
  }
  return value;
}

function readOneOf(argv, index, option, allowed) {
  const value = readOptionValue(argv, index, option);
  if (!allowed.includes(value)) {
    throw new Error(`invalid value for ${option}: ${value}`);
  }
  return value;
}

function readPositiveInteger(argv, index, option) {
  const value = readInteger(argv, index, option);
  if (value < 1) {
    throw new Error(`invalid value for ${option}: must be >= 1`);
  }
  return value;
}

function readNonNegativeInteger(argv, index, option) {
  const value = readInteger(argv, index, option);
  if (value < 0) {
    throw new Error(`invalid value for ${option}: must be >= 0`);
  }
  return value;
}

function readInteger(argv, index, option) {
  const raw = readOptionValue(argv, index, option);
  const value = Number(raw);
  if (!Number.isInteger(value)) {
    throw new Error(`invalid value for ${option}: ${raw}`);
  }
  return value;
}
