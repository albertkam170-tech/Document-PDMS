terraform {
  required_version = ">= 1.6"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 5.80" }
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }

  # State holds generated secrets (database password, AUTH_SECRET): keep it in
  # an encrypted, versioned S3 bucket with locking. Fill in and uncomment:
  # backend "s3" {
  #   bucket       = "your-org-terraform-state"
  #   key          = "pdms/prod.tfstate"
  #   region       = "ap-southeast-3"
  #   encrypt      = true
  #   use_lockfile = true
  # }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      Application = "pdms"
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}

data "aws_caller_identity" "current" {}
data "aws_availability_zones" "available" { state = "available" }

locals {
  name = "pdms-${var.environment}"
  azs  = slice(data.aws_availability_zones.available.names, 0, 2)
}
