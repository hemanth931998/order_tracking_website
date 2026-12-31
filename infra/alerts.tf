locals {
  alerts = var.alert_email == "" ? {} : merge(
    {
      site-errors = {
        text  = "The website had more than 5 errors in 15 minutes.", scope = azurerm_linux_web_app.site.id
        space = "Microsoft.Web/sites", metric = "Http5xx", how = "Total", op = "GreaterThan", limit = 5, window = "PT15M"
      }
      database-full = {
        text  = "The database is more than 80% full. Choose a bigger size in Azure.", scope = azurerm_mssql_database.orders.id
        space = "Microsoft.Sql/servers/databases", metric = "storage_percent", how = "Maximum", op = "GreaterThan", limit = 80, window = "PT1H"
      }
    },
    local.free ? {} : {
      site-down = {
        text  = "The website or its database does not answer.", scope = azurerm_linux_web_app.site.id
        space = "Microsoft.Web/sites", metric = "HealthCheckStatus", how = "Average", op = "LessThan", limit = 100, window = "PT5M"
      }
    }
  )
}

resource "azurerm_monitor_action_group" "email" {
  count               = var.alert_email == "" ? 0 : 1
  name                = "${var.app_name}-email"
  resource_group_name = azurerm_resource_group.shop.name
  short_name          = "shop"

  email_receiver {
    name                    = "owner"
    email_address           = var.alert_email
    use_common_alert_schema = true
  }
}

resource "azurerm_monitor_metric_alert" "alert" {
  for_each            = local.alerts
  name                = "${var.app_name}-${each.key}"
  resource_group_name = azurerm_resource_group.shop.name
  scopes              = [each.value.scope]
  description         = each.value.text
  severity            = 1
  frequency           = "PT5M"
  window_size         = each.value.window

  criteria {
    metric_namespace = each.value.space
    metric_name      = each.value.metric
    aggregation      = each.value.how
    operator         = each.value.op
    threshold        = each.value.limit
  }

  action {
    action_group_id = azurerm_monitor_action_group.email[0].id
  }
}
