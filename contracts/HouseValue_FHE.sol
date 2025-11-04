pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract HouseValueFHE is ZamaEthereumConfig {
    struct PropertyData {
        string propertyId;
        euint32 encryptedValue;
        uint256 publicArea;
        uint256 publicYear;
        string location;
        address owner;
        uint256 timestamp;
        uint32 decryptedValue;
        bool isVerified;
    }

    mapping(string => PropertyData) public propertyData;
    string[] public propertyIds;

    event PropertyDataCreated(string indexed propertyId, address indexed owner);
    event DecryptionVerified(string indexed propertyId, uint32 decryptedValue);

    constructor() ZamaEthereumConfig() {}

    function createPropertyData(
        string calldata propertyId,
        string calldata location,
        externalEuint32 encryptedValue,
        bytes calldata inputProof,
        uint256 publicArea,
        uint256 publicYear
    ) external {
        require(bytes(propertyData[propertyId].propertyId).length == 0, "Property data already exists");
        require(FHE.isInitialized(FHE.fromExternal(encryptedValue, inputProof)), "Invalid encrypted input");

        propertyData[propertyId] = PropertyData({
            propertyId: propertyId,
            encryptedValue: FHE.fromExternal(encryptedValue, inputProof),
            publicArea: publicArea,
            publicYear: publicYear,
            location: location,
            owner: msg.sender,
            timestamp: block.timestamp,
            decryptedValue: 0,
            isVerified: false
        });

        FHE.allowThis(propertyData[propertyId].encryptedValue);
        FHE.makePubliclyDecryptable(propertyData[propertyId].encryptedValue);
        propertyIds.push(propertyId);

        emit PropertyDataCreated(propertyId, msg.sender);
    }

    function verifyDecryption(
        string calldata propertyId, 
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        require(bytes(propertyData[propertyId].propertyId).length > 0, "Property data does not exist");
        require(!propertyData[propertyId].isVerified, "Data already verified");

        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(propertyData[propertyId].encryptedValue);

        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);
        uint32 decodedValue = abi.decode(abiEncodedClearValue, (uint32));

        propertyData[propertyId].decryptedValue = decodedValue;
        propertyData[propertyId].isVerified = true;

        emit DecryptionVerified(propertyId, decodedValue);
    }

    function getEncryptedValue(string calldata propertyId) external view returns (euint32) {
        require(bytes(propertyData[propertyId].propertyId).length > 0, "Property data does not exist");
        return propertyData[propertyId].encryptedValue;
    }

    function getPropertyData(string calldata propertyId) external view returns (
        string memory location,
        uint256 publicArea,
        uint256 publicYear,
        address owner,
        uint256 timestamp,
        bool isVerified,
        uint32 decryptedValue
    ) {
        require(bytes(propertyData[propertyId].propertyId).length > 0, "Property data does not exist");
        PropertyData storage data = propertyData[propertyId];

        return (
            data.location,
            data.publicArea,
            data.publicYear,
            data.owner,
            data.timestamp,
            data.isVerified,
            data.decryptedValue
        );
    }

    function getAllPropertyIds() external view returns (string[] memory) {
        return propertyIds;
    }

    function isAvailable() public pure returns (bool) {
        return true;
    }
}

