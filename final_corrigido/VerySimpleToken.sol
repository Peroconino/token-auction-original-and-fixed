pragma solidity ^0.5.0; // FIX B17

contract VerySimpleToken {
    string name;
    address tokenOwner;

    constructor(string memory _n) public {
        tokenOwner = msg.sender;
        name = _n;
    }

    function transfer(address to) public {
        require(msg.sender == tokenOwner);
        tokenOwner = to;
    }

    function isOwner(address d) public view returns (bool) { // FIX B17
        return (d == tokenOwner);
    }
}
