import teams from "./teams.json" with { type: "json" }
import { Settings } from "./settings_secret.js"
import winston from "winston"
import { ethers } from "ethers"
import crypto from "crypto"

export const logger = winston.createLogger({
    level : 'info',
    format : winston.format.combine(
        winston.format.colorize(),
        winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss:SSS"}),
        winston.format.printf(({ timestamp, level, message }) =>
            `${timestamp} | ${level} | ${message}`
        )

    ) ,
    transports: [
        new winston.transports.Console(),
        new winston.transports.File({ filename: 'logs.log'})
    ]
})


export class Buyer{

    constructor(market_slug){


        this.slug = market_slug
        this.host = 'https://clob.polymarket.com'
        this.pk = Settings.privateKey
        this.wallet = new ethers.Wallet(Settings.privateKey)
        // this.creda = null
        // this.clobClient = null
        this.apiKey = null
        this.secret = null
        this.passphrase = null

        this.wsStatus = false
        this.startTime = null
        this.endTime = null
        this.positionBuyPrice = null
        

        this.t1NameBetRadar = null
        this.t2NameBetRadar = null

        this.firstMarketToken = null
        this.firstMarketTeam = null
        this.firstMarketYesPrice = null

        this.secondMarketToken = null
        this.secondMarketTeam = null
        this.secondMarketYesPrice = null

        this.updaterInterval = null

    }
        

    // async createCreds(){
    //     this.creds = await new ClobClient(this.host, 137, this.wallet).deriveApiKey()
    //     this.clobClient = new ClobClient(this.host, 137, this.wallet, this.creds, 2, this.wallet.address)
    // }





    async updateMarketInfo(){
        try{
            let request = await fetch(`https://gamma-api.polymarket.com/markets/slug/${this.slug}`, 
                {
                    method: 'GET'
                }
            )
            let requestJSON = await request.json()
            // console.log(requestJSON.outcomes)
            let teams = JSON.parse(requestJSON.outcomes)
            let team1 = getTeamName(teams[0].toLowerCase())
            let team2 = getTeamName(teams[1].toLowerCase())
            let clobTokens = JSON.parse(requestJSON.clobTokenIds)
            if(team1 == this.firstMarketTeam){
                this.firstMarketToken = clobTokens[0]
                this.secondMarketToken = clobTokens[1]
            }else if(team2 == this.firstMarketTeam){
                this.firstMarketToken = clobTokens[1]
                this.secondMarketToken = clobTokens[0]
            }

            let priceReqFirst = await fetch(`https://clob.polymarket.com/book?token_id=${this.firstMarketToken}`, { method: 'GET' });
            let priceReqFirstJSON = await priceReqFirst.json();
            this.firstMarketYesPrice = Math.min(...priceReqFirstJSON.asks.map(a => Math.round(Number(a.price) * 100)))

            let priceReqSecond = await fetch(`https://clob.polymarket.com/book?token_id=${this.secondMarketToken}`, {method: 'GET'})
            let priceReqSecondJSON = await priceReqSecond.json()
            this.secondMarketYesPrice = Math.min(...priceReqSecondJSON.asks.map(a => Math.round(Number(a.price) * 100)))
            let ttt = 100
        }catch(e){
            logger.error(`Error during updateMarketInfo : ${e}`)
        }


    }

    async startMarketUpdater() {

        if (this.updaterInterval) return;
        this.updateMarketInfo().catch(logger.error);

        this.updaterInterval = setInterval(async () => {
            try {
                await this.updateMarketInfo()
            } catch (e) {
                logger.error(`Market updater error: ${JSON.stringify(e)}`);
            }
        }, 30_000);

        logger.info("Market updater started");
        
    }

    stopMarketUpdater() {
        if (!this.updaterInterval) return;

        clearInterval(this.updaterInterval);
        this.updaterInterval = null;

        logger.info("Market updater stopped");
    }




    async postOrder(tokenId, side, price, size ) {
        try{
            let realPrice = price / 100
            let address = this.wallet.address
            let timestamp = await (await fetch('https://clob.polymarket.com/time')).text()

            let expiration = Math.floor(Date.now() / 1000) + (side === 'BUY' ? 90 : 600)

            let makerAmount, takerAmount
            if (side === 'BUY') {
                // Покупаем токен: отдаём деньги, получаем токен
                makerAmount = Math.round(size * realPrice * 1e6).toString()                           // токены, которые получаем
                takerAmount = (Math.round(size * 1e6)).toString()     // деньги, которые отдаём
            } else {
                // Продаём токен: отдаём токен, получаем деньги
                makerAmount = (Math.round(size * 1e6)).toString()                       // токены, которые отдаём
                takerAmount = Math.round(size * realPrice * 1e6).toString()     // деньги, которые получаем
            }

            // let tokenIdhex = "0x" + BigInt(tokenId).toString(16)
            let order = {
                maker: Settings.polyAddress,
                signer: address,
                taker: '0x0000000000000000000000000000000000000000',
                tokenId: tokenId,
                makerAmount: makerAmount,                        // shares
                takerAmount: takerAmount,                // in usd
                side: side,
                expiration: expiration.toString(),
                nonce: '0',
                feeRateBps: '0',   // for nhl is 0 for now
                salt: Math.round(Math.random() * Date.now()),
                signatureType: 0,
            }
            const domain = {
                name: "Polymarket CTF Exchange",
                version: "1",
                chainId: 137,
                verifyingContract: "0x4bfb41d5b3570defd03c39a9a4d8de6bd8b8982e"
            }
            const types = {
                Order: [
                    { name: "salt",          type: "uint256" },
                    { name: "maker",         type: "address" },
                    { name: "signer",        type: "address" },
                    { name: "taker",         type: "address" },
                    { name: "tokenId",       type: "uint256" },
                    { name: "makerAmount",   type: "uint256" },
                    { name: "takerAmount",   type: "uint256" },
                    { name: "expiration",    type: "uint256" },
                    { name: "nonce",         type: "uint256" },
                    { name: "feeRateBps",    type: "uint256" },
                    { name: "side",          type: "uint8" },
                    { name: "signatureType", type: "uint8" }
                ]
            }
            let orderForSigning = {
                maker: order.maker,
                signer: order.signer,
                taker: order.taker,
                tokenId: BigInt(tokenId),
                makerAmount: BigInt(makerAmount),                        // shares
                takerAmount: BigInt(takerAmount),                // in usd
                side: side === 'BUY' ? 0 : 1,
                expiration: BigInt(expiration),
                nonce: BigInt(0),
                feeRateBps: BigInt(0),   // for nhl is 0 for now
                salt: BigInt(order.salt),
                signatureType: order.signatureType,
            }
            let signature = await this.wallet.signTypedData(
                domain,
                types,
                orderForSigning
            )
            order.signature = signature
            let body = {
                order: order,
                owner: this.apiKey,
                orderType: 'GTD',
                deferExec: false
            }
            let bodyString = JSON.stringify(body)
            
            let hmacSignature = this.buildPolyHmacSignature(this.secret, timestamp, 'POST', '/order', bodyString)

            
            let res = await fetch(`${this.host}/order`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'POLY_ADDRESS': address,
                    'POLY_SIGNATURE': hmacSignature,
                    'POLY_TIMESTAMP': timestamp,
                    'POLY_API_KEY': this.apiKey,
                    'POLY_PASSPHRASE': this.passphrase,
                },
                body: bodyString,    
            })
            let orderResponse = await res.json()
            
            logger.info(`Order success is - ${orderResponse.success}`)
            logger.info(`Order id is - ${orderResponse.orderID}`)
            logger.info(`Order statuis is - ${orderResponse.status}`)

            return orderResponse
        }catch(e){
            logger.error(`Error with postOrder - ${e}`)
        }
    }


    async getPositions(orderId) {
        try {
            let pos = false
            let counter = 0
            let positionNow = 0

            while (!pos && counter < 3) {
                await delay(11_000)
                let timestamp = Math.floor(Date.now() / 1000).toString();

                // Формируем HMAC подпись для запроса GET /order/{orderId}
                let hmacSignature = this.buildPolyHmacSignature(
                    this.secret,
                    timestamp,
                    'GET',
                    `/order/${orderId}`
                )

                const res = await fetch(`${this.host}/order/${orderId}`, {
                    method: 'GET',
                    headers: {
                        'Content-Type': 'application/json',
                        'POLY_ADDRESS': this.wallet.address,
                        'POLY_API_KEY': this.apiKey,
                        'POLY_PASSPHRASE': this.passphrase,
                        'POLY_SIGNATURE': hmacSignature,
                        'POLY_TIMESTAMP': timestamp
                    }
                })

                const orderInfo = await res.json()
                positionNow = Number(orderInfo.size_matched || 0);
                if (positionNow > 0) {
                    pos = true
                    this.positionBuyPrice = Number(orderInfo.price) * 100
                    return positionNow
                }
                counter++
            }

            return positionNow
        } catch (e) {
            logger.error(`Problem in getPositions: ${e}`);
        }
    }





    async buildClobSignature() {
        let signature, timestamp, address, nonce
        try{
            const MSG_TO_SIGN = "This message attests that I control the given wallet"
            address = this.wallet.address
            timestamp = await (await fetch('https://clob.polymarket.com/time')).text()
            nonce = 0
            let domain = {
                name: "ClobAuthDomain",
                version: "1",
                chainId: 137,
            };

            let types = {
                ClobAuth: [
                    { name: "address", type: "address" },
                    { name: "timestamp", type: "string" },
                    { name: "nonce", type: "uint256" },
                    { name: "message", type: "string" },
                ],
            };

            let value = {
                address,
                timestamp,
                nonce,
                message: MSG_TO_SIGN,
            };

            signature = await this.wallet.signTypedData(domain, types, value)

            return {
                signature,
                timestamp,
                address,
                nonce
            }
        }catch(e){
            logger.error(`Error with buildClobSignature - ${e}`)
        }
    }

    async getOrCreateApiKey() {
        try{
            const auth = await this.buildClobSignature()

            let res = await fetch(`${this.host}/auth/derive-api-key`, {
                method: "GET",
                headers: {
                    "POLY_ADDRESS": auth.address,
                    "POLY_SIGNATURE": auth.signature,
                    "POLY_TIMESTAMP": auth.timestamp,
                    "POLY_NONCE": auth.nonce.toString(),
                },
            });

            if (!res.ok) {
                res = await fetch(`${this.host}/auth/api-key`, {
                    method: "POST",
                    headers: {
                        "POLY_ADDRESS": auth.address,
                        "POLY_SIGNATURE": auth.signature,
                        "POLY_TIMESTAMP": auth.timestamp,
                        "POLY_NONCE": auth.nonce.toString(),
                    },
                });
            }

            let data = await res.json()

            this.apiKey = data.apiKey
            this.secret = data.secret
            this.passphrase = data.passphrase
            return data
        }catch(e){
            logger.error(`Error with getOrCreateApiKey - ${e}`)
        }
    }




    
    buildPolyHmacSignature(secret, timestamp, method, requestPath, body = "") {
        try{
            const message = `${timestamp}${method.toUpperCase()}${requestPath}${body}`;

            const key = Buffer.from(secret, "base64");

            const signature = crypto
                .createHmac("sha256", key)
                .update(message)
                .digest("base64");

            return signature
                .replace(/\+/g, "-")
                .replace(/\//g, "_");
        }catch(e){
            logger.error(`Error with buildPolyHmacSignature - ${e}`)
        }
    }








}




export function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}


export function getTeamName(name){
    for (const team of teams){
        if (team.name.includes(name)) return team.id
        if (team.aliases.includes(name)) return team.id
    }
    return null
}
