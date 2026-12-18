variable "region" {
  description = "AWS region. ap-southeast-3 = Jakarta."
  type        = string
  default     = "ap-southeast-3"
}

variable "environment" {
  description = "Environment name, used in resource names (prod, staging…)."
  type        = string
  default     = "prod"
}

variable "domain_name" {
  description = "Public host name of the application, e.g. pdms.example.co.id. Becomes APP_URL."
  type        = string
}

variable "certificate_arn" {
  description = "ACM certificate ARN for domain_name, in the same region as the ALB."
  type        = string
}

variable "image_tag" {
  description = "Tag of the pdms-web and pdms-worker images in ECR to run."
  type        = string
  default     = "latest"
}

variable "vpc_cidr" {
  type    = string
  default = "10.40.0.0/16"
}

# ------------------------------------------------------------------ database

variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}

variable "db_allocated_storage_gb" {
  type    = number
  default = 50
}

variable "db_max_allocated_storage_gb" {
  description = "Storage autoscaling ceiling."
  type        = number
  default     = 200
}

variable "db_multi_az" {
  description = "Standby in a second AZ with automatic failover. Keep true in production."
  type        = bool
  default     = true
}

variable "db_backup_retention_days" {
  type    = number
  default = 14
}

# ------------------------------------------------------------------ compute

variable "web_desired_count" {
  description = "Web tasks behind the ALB. Login and API rate limits are per task (in memory), so N tasks allow N× the configured rate."
  type        = number
  default     = 2
}

variable "web_cpu" {
  type    = number
  default = 512
}

variable "web_memory" {
  type    = number
  default = 1024
}

variable "worker_desired_count" {
  description = "Background workers. More than one is safe (SKIP LOCKED / advisory locks)."
  type        = number
  default     = 1
}

variable "worker_cpu" {
  type    = number
  default = 256
}

variable "worker_memory" {
  type    = number
  default = 512
}

variable "db_connection_limit" {
  description = "Prisma pool size per task. Keep (web + worker tasks) × this well under the RDS max_connections."
  type        = number
  default     = 10
}

# ------------------------------------------------------------------ notifications (optional)

variable "smtp" {
  description = "SMTP settings from the environment (read-only in the UI). Leave host empty to configure SMTP in Administration instead."
  type = object({
    host     = string
    port     = number
    security = string
    user     = string
    password = string
    from     = string
  })
  default   = { host = "", port = 587, security = "STARTTLS", user = "", password = "", from = "" }
  sensitive = true
}

variable "telegram_bot_token" {
  description = "Optional; empty = configure in Administration (stored encrypted)."
  type        = string
  default     = ""
  sensitive   = true
}

variable "alarm_topic_arn" {
  description = "Optional SNS topic for CloudWatch alarms. Empty = alarms without notifications."
  type        = string
  default     = ""
}
