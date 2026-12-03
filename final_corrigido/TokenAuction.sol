pragma solidity ^0.5.0; // [B17]

import "./VerySimpleToken.sol";

contract TokenAuction {
    enum AuctionStates { Prep, Bid, Finished, Cancelled } // [B13]

    address payable owner;
    struct OneAuction {
        AuctionStates myState;
        mapping (address => bool) collateral;
        uint duration; // [B11]
        uint blocklimit;
        address winner;
        address payable tokenOwner;
        uint winnerBid;
        bool tokenPaid; // [B06]
        bool payment;
        VerySimpleToken token;
    }

    uint collateralValue;
    uint contractFee;
    uint feeBalance; // [B03]
    uint constant paymentWindow = 100; // [B10] blocos

    mapping (string => OneAuction) myAuctions;
    mapping (address => bytes32) activeAuction; // [B12]
    mapping (address => bool) approvedToken; // [B14]

    constructor(uint c, uint fee) public {
        require(fee <= c, "Fee above collateral"); // [B05]
        owner = msg.sender;
        collateralValue = c;
        contractFee = fee;
    }

    function approveToken(address t) public { // [B14]
        require(msg.sender == owner, "Only the owner"); // [B14]
        approvedToken[t] = true; // [B14]
    }

    function createAuction(string memory name, uint time, VerySimpleToken t) public {
        OneAuction storage a = myAuctions[name];
        require(a.tokenOwner == address(0), "Name already used"); // [B01]
        require(approvedToken[address(t)], "Token not approved"); // [B14]
        require(t.isOwner(msg.sender), "You must own the token to create one auction!");
        a.duration = time; // [B11]
        a.tokenOwner = msg.sender;
        a.token = t;
        activeAuction[address(t)] = keccak256(bytes(name)); // [B12]
    }

    function initAuction(string memory name) public {
        OneAuction storage a = myAuctions[name];
        require(a.myState == AuctionStates.Prep, "The auction should be in Prep state");
        require(msg.sender == a.tokenOwner, "Only the seller"); // [B12]
        require(activeAuction[address(a.token)] == keccak256(bytes(name)), "Stale auction"); // [B12]
        require(a.token.isOwner(address(this)), "The contract should own the token");
        a.blocklimit = block.number + a.duration; // [B11]
        a.myState = AuctionStates.Bid;
    }

    function cancelAuction(string memory name) public { // [B13]
        OneAuction storage a = myAuctions[name]; // [B13]
        require(a.myState == AuctionStates.Prep, "Already started"); // [B13]
        require(msg.sender == a.tokenOwner, "Only the seller"); // [B13]
        require(activeAuction[address(a.token)] == keccak256(bytes(name)), "Stale auction"); // [B13]
        a.myState = AuctionStates.Cancelled; // [B13]
        if (a.token.isOwner(address(this))) { // [B13]
            a.token.transfer(a.tokenOwner); // [B13]
        }
    }

    function verifyFinished(OneAuction storage a) private {
        if (a.myState == AuctionStates.Bid && block.number > a.blocklimit) { // [B11]
            a.myState = AuctionStates.Finished;
        }
    }

    function sendCollateral(string memory name) public payable {
        OneAuction storage a = myAuctions[name];
        verifyFinished(a); // [B08]
        require(a.myState == AuctionStates.Bid, "The auction should be in Bid state"); // [B08]
        require(msg.value == collateralValue, "You should send the corretc value!");
        require(!a.collateral[msg.sender], "Collateral already sent"); // [B07]
        a.collateral[msg.sender] = true;
    }

    function bid(string memory name, uint v) public {
        OneAuction storage a = myAuctions[name];
        verifyFinished(a);
        require(a.myState == AuctionStates.Bid, "The auction should be in Bid state");
        require(a.collateral[msg.sender], "Send the collateral value before bidding.");
        require(msg.sender != a.tokenOwner, "Seller cannot bid"); // [B16]
        require(v >= collateralValue, "Bid below collateral"); // [B04] [B05]
        if (v > a.winnerBid) {
            a.winnerBid = v;
            a.winner = msg.sender;
        }
    }

    function claimToken(string memory name) public payable {
        OneAuction storage a = myAuctions[name];
        verifyFinished(a);
        require(a.myState == AuctionStates.Finished, "Wait a minute, boys, this one is not dead yet");
        require(msg.sender == a.winner, "Only the winner"); // [B02]
        require(a.collateral[msg.sender], "Already claimed"); // [B02]
        require(block.number <= a.blocklimit + paymentWindow, "Payment window closed"); // [B10]
        require(msg.value == a.winnerBid - collateralValue, "Pay First....");
        a.collateral[msg.sender] = false; // [B15]
        a.tokenPaid = true; // [B06]
        a.token.transfer(msg.sender);
    }

    function claimCollateral(string memory name) public {
        OneAuction storage a = myAuctions[name];
        verifyFinished(a);
        require(a.myState == AuctionStates.Finished, "Wait a minute, boys, this one is not dead yet");
        require(a.collateral[msg.sender], "Nope");
        require(msg.sender != a.winner, "You cant claim the collateral");
        a.collateral[msg.sender] = false; // [B15]
        msg.sender.transfer(collateralValue);
    }

    function getProfit(string memory name) public {
        OneAuction storage a = myAuctions[name];
        verifyFinished(a);
        require(a.myState == AuctionStates.Finished, "Not finished"); // [B06]
        require(a.tokenPaid, "Wait for payment"); // [B06]
        require(!a.payment, "I will not pay twice!");
        a.payment = true; // [B15]
        feeBalance += contractFee; // [B03]
        a.tokenOwner.transfer(a.winnerBid - contractFee);
    }

    function reclaimToken(string memory name) public { // [B09]
        OneAuction storage a = myAuctions[name]; // [B09]
        verifyFinished(a); // [B09]
        require(a.myState == AuctionStates.Finished, "Not finished"); // [B09]
        require(msg.sender == a.tokenOwner, "Only the seller"); // [B09]
        require(a.winner == address(0), "There is a winner"); // [B09]
        require(!a.payment, "Already closed"); // [B09]
        a.payment = true; // [B09]
        a.token.transfer(a.tokenOwner); // [B09]
    }

    function defaultAuction(string memory name) public { // [B10]
        OneAuction storage a = myAuctions[name]; // [B10]
        verifyFinished(a); // [B10]
        require(a.myState == AuctionStates.Finished, "Not finished"); // [B10]
        require(msg.sender == a.tokenOwner, "Only the seller"); // [B10]
        require(block.number > a.blocklimit + paymentWindow, "Winner can still pay"); // [B10]
        require(a.collateral[a.winner], "Nothing to default"); // [B10]
        require(!a.payment, "Already closed"); // [B10]
        a.collateral[a.winner] = false; // [B10]
        a.payment = true; // [B10]
        feeBalance += contractFee; // [B03] [B10]
        a.token.transfer(a.tokenOwner); // [B10]
        a.tokenOwner.transfer(collateralValue - contractFee); // [B10]
    }

    function getFee() public {
        require(msg.sender == owner, "Only the owner"); // [B03]
        uint v = feeBalance; // [B03]
        feeBalance = 0; // [B03]
        owner.transfer(v);
    }
}
