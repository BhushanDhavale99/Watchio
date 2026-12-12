import { Router } from 'express'
import { getHealthStatus } from '../controllers/health.controller.js'

const healthRouter = Router()

healthRouter.get('/health', getHealthStatus)

export default healthRouter
