function initialOnboardingStatus({ hasStateFile, savedStatus, smoke = false }) {
  if (smoke) return "complete";
  if (["needed", "complete"].includes(savedStatus)) return savedStatus;
  return hasStateFile ? "complete" : "needed";
}

module.exports = { initialOnboardingStatus };
