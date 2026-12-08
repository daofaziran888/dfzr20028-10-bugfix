export {
  saveOfflineDraft,
  syncDrafts,
  pendingDraftCount,
  clearSyncedDrafts,
  removeDraft,
  getDraftQueue,
} from './offline-sync'

export {
  analyzeGrowth,
  batchAnalyzeGrowth,
  assertAlertCanDriveHazard,
  currentAlertUsesWithdrawn,
} from './growth-alert'
export type { GrowthAlert, GrowthSeverity } from './growth-alert'

export {
  parseMeasureNumber,
  parseCrownAverage,
  isWithdrawnRow,
  sameTreeCode,
  normalizeTreeCode,
  sortMeasurementsAsc,
  getGrowthRows,
  getEffectiveGrowthRows,
  getWithdrawnGrowthRows,
  getEffectiveMeasurements,
  getWithdrawnMeasurements,
  getLatestEffectiveMeasurement,
  getMobileRecheckReadings,
  basisStateFor,
  buildBasisText,
  BASIS_SUFFICIENT,
  BASIS_NEED_SUPPLEMENT,
  BASIS_EMPTY,
} from './growth-basis'
export type { EffectiveMeasurement, BasisState } from './growth-basis'

export {
  listRecheckTickets,
  reloadRecheckTickets,
  saveRecheckTickets,
  resetGrowthRecheckScenario,
  clearRecheckTickets,
  getRecheckTicket,
  getTicketsForTree,
  ticketValidReadings,
  listPendingMeasurementFollowups,
  getReopenStatus,
  evaluateOriginalClaim,
  submitErrorCheck,
  findConclusionsForCheck,
  linkHazardConclusion,
  continueWithOriginalClaim,
  transferTicketToSuccessor,
  closeRecheckTicket,
  buildScenarioTickets,
  getTree23Alert,
  SCENARIO_TREE_CODE,
  SCENARIO_CHECK_NO,
  SCENARIO_TICKET_NO,
} from './growth-recheck'
export type {
  RecheckTicket,
  ClaimEvaluation,
  MeasurementFollowup,
  WorkflowResult,
  CheckRecord,
  AttachedReading,
} from './growth-recheck'

export {
  getHazardGrowthBasis,
  createHazardFromGrowthBasis,
  listRiskCases,
  listUnclaimedRiskCases,
  claimRiskCase,
  withdrawHistoricalHazardConclusion,
  confirmHazardWithBasis,
} from './hazard-basis'
export type { HazardBasisView, CreateHazardFromBasisInput, CreateHazardResult } from './hazard-basis'

export { checkPestControl, scanUncontrolledPests } from './pest-control-link'
export { getRouteCoverage } from './route-coverage'
export { validateBudget } from './restore-budget'
export { checkDonationExpiry } from './donation-expiry'
export { analyzeExpertFlow } from './expert-flow'
export { generateDashboard } from './dashboard'
export { getGrowthTimeline, getExportTimeline } from './timeline'

// ===== 场景术语兼容别名（同一套实现，便于按业务语言调用） =====
export { getEffectiveGrowthRows as getValidGrowthRows } from './growth-basis'
export { getLatestEffectiveMeasurement as getLatestGrowthReading } from './growth-basis'
export { analyzeGrowth as getGrowthAlert } from './growth-alert'
export { evaluateOriginalClaim as evaluateRecheckClaim } from './growth-recheck'
export { submitErrorCheck as recordErrorCheck } from './growth-recheck'
export { continueWithOriginalClaim as resolveClaimContinue } from './growth-recheck'
export { transferTicketToSuccessor as handoverToSuccessor } from './growth-recheck'
export { listPendingMeasurementFollowups as getPendingMeasurementHandlers } from './growth-recheck'
export { createHazardFromGrowthBasis as openGrowthRiskCase } from './hazard-basis'
