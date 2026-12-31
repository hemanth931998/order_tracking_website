locals {
  free = var.plan_sku == "F1"
}

resource "azurerm_resource_group" "shop" {
  name     = "${var.app_name}-rg"
  location = var.location
}

resource "azurerm_service_plan" "plan" {
  name                = "${var.app_name}-plan"
  resource_group_name = azurerm_resource_group.shop.name
  location            = azurerm_resource_group.shop.location
  os_type             = "Linux"
  sku_name            = var.plan_sku
}

# Terraform creates the empty website. azure/deploy.ps1 -CodeOnly uploads the code.
resource "azurerm_linux_web_app" "site" {
  name                    = var.app_name
  resource_group_name     = azurerm_resource_group.shop.name
  location                = azurerm_resource_group.shop.location
  service_plan_id         = azurerm_service_plan.plan.id
  https_only              = true
  client_affinity_enabled = false

  site_config {
    always_on           = !local.free
    app_command_line    = "dotnet OrderTracker.Api.dll"
    minimum_tls_version = "1.2"
    ftps_state          = "Disabled"
    http2_enabled       = true
    use_32_bit_worker   = local.free

    # The free plan has no health check.
    health_check_path                 = local.free ? null : "/health"
    health_check_eviction_time_in_min = local.free ? null : 10

    application_stack {
      dotnet_version = "10.0" # same as TargetFramework in api/OrderTracker.Api.csproj
    }
  }

  connection_string {
    name  = "Default"
    type  = "SQLAzure"
    value = "Server=tcp:${azurerm_mssql_server.sql.fully_qualified_domain_name},1433;Database=${azurerm_mssql_database.orders.name};User ID=${var.sql_username};Password=${var.sql_password};Encrypt=True;Connect Timeout=30"
  }

  app_settings = {
    Store__Name        = var.store.name
    Store__Phone       = var.store.phone
    Store__CountryCode = var.store.country_code
    Store__Address     = var.store.address
    Store__Hours       = var.store.hours
    Store__MapUrl      = var.store.map_url
    Admin__Username    = var.shop_username
    Admin__Password    = var.shop_password
    # Lets the app see each visitor's real address, which the rate limits need.
    ASPNETCORE_FORWARDEDHEADERS_ENABLED = "true"
  }

  logs {
    http_logs {
      file_system {
        retention_in_days = 7
        retention_in_mb   = 35
      }
    }
  }

  lifecycle {
    # azure/whatsapp.ps1 sets these keys, so Terraform leaves them alone.
    ignore_changes = [
      app_settings["WhatsApp__PhoneNumberId"],
      app_settings["WhatsApp__AccessToken"],
      app_settings["WhatsApp__AppSecret"],
      app_settings["WhatsApp__VerifyToken"],
    ]
  }
}
