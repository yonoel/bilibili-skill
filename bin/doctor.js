#!/usr/bin/env node
import { collectDoctorReport, formatDoctorReport } from '../src/doctor.js';

console.log(formatDoctorReport(await collectDoctorReport()));

