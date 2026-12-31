// Warnings by email, and a lock against deleting the orders. Run it with protect.ps1.
param appName string
param alertEmail string
param sqlServerName string
@description('The health check does not run on the free plan, so there is no site-down warning there.')
param healthCheck bool

resource site 'Microsoft.Web/sites@2022-09-01' existing = {
  name: appName
}
resource sqlServer 'Microsoft.Sql/servers@2021-11-01' existing = {
  name: sqlServerName
}
resource database 'Microsoft.Sql/servers/databases@2021-11-01' existing = {
  parent: sqlServer
  name: 'ClothStoreOrders'
}

resource lock 'Microsoft.Authorization/locks@2020-05-01' = {
  scope: database
  name: 'keep-orders'
  properties: {
    level: 'CanNotDelete'
    notes: 'Holds all orders. Remove this lock first if you really want to delete the database.'
  }
}

resource email 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: '${appName}-email'
  location: 'global'
  properties: {
    groupShortName: 'shop'
    enabled: true
    emailReceivers: [
      { name: 'owner', emailAddress: alertEmail, useCommonAlertSchema: true }
    ]
  }
}

var alerts = [
  { name: 'site-down', text: 'The website or its database does not answer.', scope: site.id, metric: 'HealthCheckStatus', op: 'LessThan', limit: 100, how: 'Average', window: 'PT5M' }
  { name: 'site-errors', text: 'The website had more than 5 errors in 15 minutes.', scope: site.id, metric: 'Http5xx', op: 'GreaterThan', limit: 5, how: 'Total', window: 'PT15M' }
  { name: 'database-full', text: 'The database is more than 80% full. Choose a bigger size in Azure.', scope: database.id, metric: 'storage_percent', op: 'GreaterThan', limit: 80, how: 'Maximum', window: 'PT1H' }
]

resource alert 'Microsoft.Insights/metricAlerts@2018-03-01' = [for a in alerts: if (healthCheck || a.name != 'site-down') {
  name: '${appName}-${a.name}'
  location: 'global'
  properties: {
    description: a.text
    severity: 1
    enabled: true
    scopes: [a.scope]
    evaluationFrequency: 'PT5M'
    windowSize: a.window
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        { name: 'rule', criterionType: 'StaticThresholdCriterion', metricName: a.metric, operator: a.op, threshold: a.limit, timeAggregation: a.how }
      ]
    }
    actions: [
      { actionGroupId: email.id }
    ]
  }
}]
