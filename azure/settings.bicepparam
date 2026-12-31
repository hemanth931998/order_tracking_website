using './main.bicep'

// Your shop's details. The customer sees the name, phone, address and hours.
param storeName = 'S & S Fashions'
param storePhone = '+91 86392 67828'
param countryCode = '91'
param storeAddress = 'Beside Mruthyunjayakunta Shivalayam, N.G.O Colony, Chinna Chauku, Kadapa, Andhra Pradesh'
param storeHours = 'Monday to Saturday, 9 AM to 10 PM. Closed on Sunday.'
param storeMapUrl = 'https://share.google/TGepAhPoCHNnpfTqZ'

param shopUsername = 'admin'
param sqlUsername = 'storeadmin'

// deploy.ps1 fills these in. Never write passwords in this file.
param appName = readEnvironmentVariable('DEPLOY_APP_NAME', 'example-app-name')
param shopPassword = readEnvironmentVariable('DEPLOY_SHOP_PASSWORD', '')
param sqlPassword = readEnvironmentVariable('DEPLOY_SQL_PASSWORD', '')

// F1 is the free website plan, B1 is the paid one. Change the live site with plan.ps1.
param planSku = 'F1'
