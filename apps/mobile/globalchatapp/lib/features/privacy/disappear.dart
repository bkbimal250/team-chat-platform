const retentionFiveMonths = 15768000;

const disappearTimers = <int>[86400, 604800, 2592000, 7776000, retentionFiveMonths];

String disappearLabel(int? seconds) {
  switch (seconds) {
    case 86400:
      return '24 hours';
    case 604800:
      return '7 days';
    case 2592000:
      return '30 days';
    case 7776000:
      return '90 days';
    case retentionFiveMonths:
      return '5 months';
    default:
      return 'Not set';
  }
}
