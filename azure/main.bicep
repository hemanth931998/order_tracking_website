@description('Name of the website: https://<appName>.azurewebsites.net. Must be unique in all of Azure.')
@minLength(3)
@maxLength(40)
param appName string

param location string = resourceGroup().location
param storeName string
param storePhone string
param countryCode string
param storeAddress string
param storeHours string
param storeMapUrl string

@description('F1 is free, sleeps when nobody uses it and has daily limits. B1 costs money and is always on.')
param planSku string = 'B1'

@description('Must match TargetFramework in api/OrderTracker.Api.csproj.')
param runtime string = 'DOTNETCORE|10.0'

param shopUsername string
@secure()
@minLength(12)
param shopPassword string

param sqlUsername string
@secure()
@minLength(12)
param sqlPassword string

resource sqlServer 'Microsoft.Sql/servers@2021-11-01' = {
  name: toLower('${appName}-sql-${uniqueString(resourceGroup().id)}')
  location: location
  properties: {
    administratorLogin: sqlUsername
    administratorLoginPassword: sqlPassword
    minimalTlsVersion: '1.2'
  }
}

// 0.0.0.0 is Azure's special rule for "allow Azure services". It does not open the server to the internet.
resource allowAzure 'Microsoft.Sql/servers/firewallRules@2021-11-01' = {
  parent: sqlServer
  name: 'AllowAzureServices'
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'
  }
}

resource database 'Microsoft.Sql/servers/databases@2021-11-01' = {
  parent: sqlServer
  name: 'ClothStoreOrders'
  location: location
  sku: {
    name: 'Basic'
    tier: 'Basic'
  }
}

resource plan 'Microsoft.Web/serverfarms@2022-09-01' = {
  name: '${appName}-plan'
  location: location
  kind: 'linux'
  sku: {
    name: planSku
  }
  properties: {
    reserved: true
  }
}

resource site 'Microsoft.Web/sites@2022-09-01' = {
  name: appName
  location: location
  kind: 'app,linux'
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    clientAffinityEnabled: false
    siteConfig: {
      linuxFxVersion: runtime
      appCommandLine: 'dotnet OrderTracker.Api.dll'
      alwaysOn: planSku != 'F1'
      healthCheckPath: planSku == 'F1' ? null : '/health'
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
      http20Enabled: true
      connectionStrings: [
        {
          name: 'Default'
          type: 'SQLAzure'
          connectionString: 'Server=tcp:${sqlServer.properties.fullyQualifiedDomainName},1433;Database=${database.name};User ID=${sqlUsername};Password=${sqlPassword};Encrypt=True;Connect Timeout=30'
        }
      ]
      appSettings: [
        { name: 'Store__Name', value: storeName }
        { name: 'Store__Phone', value: storePhone }
        { name: 'Store__CountryCode', value: countryCode }
        { name: 'Store__Address', value: storeAddress }
        { name: 'Store__Hours', value: storeHours }
        { name: 'Store__MapUrl', value: storeMapUrl }
        { name: 'Admin__Username', value: shopUsername }
        { name: 'Admin__Password', value: shopPassword }
        // Lets the app see each visitor's real address, which the rate limits need.
        { name: 'ASPNETCORE_FORWARDEDHEADERS_ENABLED', value: 'true' }
      ]
    }
  }
}

output url string = 'https://${site.properties.defaultHostName}'
